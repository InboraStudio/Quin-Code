//! Regex-based symbol extraction. Pure Rust (no napi types) so it is unit-testable.
//!
//! All regexes are compiled exactly once (`LazyLock`). Line/column positions are computed
//! with a precomputed line-start table + binary search (`LineIndex`), so extraction is
//! O(n log n) in file size instead of the previous O(n^2).

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

/// Kind of an extracted symbol. Exposed to JS as a lowercase string (`as_str`).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum SymbolKind {
    Function,
    Method,
    Class,
    Interface,
    Struct,
    Enum,
    Trait,
    TypeAlias,
    Constant,
    Variable,
    Module,
    Signal,
    Macro,
}

impl SymbolKind {
    pub fn as_str(self) -> &'static str {
        match self {
            SymbolKind::Function => "function",
            SymbolKind::Method => "method",
            SymbolKind::Class => "class",
            SymbolKind::Interface => "interface",
            SymbolKind::Struct => "struct",
            SymbolKind::Enum => "enum",
            SymbolKind::Trait => "trait",
            SymbolKind::TypeAlias => "type",
            SymbolKind::Constant => "constant",
            SymbolKind::Variable => "variable",
            SymbolKind::Module => "module",
            SymbolKind::Signal => "signal",
            SymbolKind::Macro => "macro",
        }
    }
}

/// An extracted symbol. `line` and `column` are 1-based; `column` counts UTF-16 code units
/// (the same unit Monaco / VS Code use for columns).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Symbol {
    pub name: String,
    pub kind: SymbolKind,
    pub line: u32,
    pub column: u32,
}

/// Maximum symbols kept per file (protects against generated / minified files).
const MAX_SYMBOLS_PER_FILE: usize = 5_000;

/// Words that must never be reported as a function/method/type name.
const KEYWORDS: &[&str] = &[
    "if", "else", "elif", "for", "foreach", "while", "do", "switch", "case", "return", "catch",
    "try", "finally", "throw", "new", "delete", "sizeof", "typeof", "using", "lock", "fixed",
    "when", "match", "function", "await", "yield", "in", "not", "and", "or", "with", "until",
    "repeat", "then", "end", "loop", "default", "goto", "break", "continue", "static_assert",
    "defined", "alignof", "decltype",
];

pub fn is_keyword(word: &str) -> bool {
    KEYWORDS.contains(&word)
}

// ---------------------------------------------------------------------------------------------
// Line index
// ---------------------------------------------------------------------------------------------

/// Byte offsets of every line start, for O(log n) offset -> (line, column) lookups.
pub struct LineIndex<'a> {
    text: &'a str,
    starts: Vec<usize>,
}

impl<'a> LineIndex<'a> {
    pub fn new(text: &'a str) -> Self {
        let mut starts = Vec::with_capacity(text.len() / 32 + 1);
        starts.push(0);
        starts.extend(memchr_newlines(text.as_bytes()).map(|i| i + 1));
        Self { text, starts }
    }

    /// 0-based line number containing byte `offset`.
    pub fn line_of(&self, offset: usize) -> usize {
        self.starts.partition_point(|&s| s <= offset).saturating_sub(1)
    }

    /// Byte offset of the start of 0-based `line`.
    pub fn line_start(&self, line: usize) -> usize {
        self.starts[line]
    }

    /// Byte range of 0-based `line`, excluding the trailing `\n` / `\r\n`.
    pub fn line_range(&self, line: usize) -> (usize, usize) {
        let start = self.starts[line];
        let mut end = self.starts.get(line + 1).map(|e| e - 1).unwrap_or(self.text.len());
        if end > start && self.text.as_bytes()[end - 1] == b'\r' {
            end -= 1;
        }
        (start, end)
    }

    pub fn line_count(&self) -> usize {
        self.starts.len()
    }

    /// 1-based (line, column) for a byte offset. Column is in UTF-16 code units.
    pub fn position(&self, offset: usize) -> (u32, u32) {
        let line = self.line_of(offset);
        let start = self.starts[line];
        let col = utf16_len(&self.text[start..offset]);
        (line as u32 + 1, col as u32 + 1)
    }
}

fn memchr_newlines(bytes: &[u8]) -> impl Iterator<Item = usize> + '_ {
    bytes.iter().enumerate().filter(|(_, &b)| b == b'\n').map(|(i, _)| i)
}

pub fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

// ---------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------

/// How the kind of a captured symbol is decided.
#[derive(Clone, Copy)]
enum KindRule {
    Fixed(SymbolKind),
    /// Function at column 0, method when indented.
    FnOrMethod,
    /// Group 1 is a keyword (class/struct/enum/...) that decides the kind, group 2 the name.
    Keyword,
}

struct Rule {
    re: Regex,
    kind: KindRule,
}

fn rule(pattern: &str, kind: KindRule) -> Rule {
    Rule {
        re: Regex::new(pattern).unwrap_or_else(|e| panic!("bad symbol regex {pattern}: {e}")),
        kind,
    }
}

use KindRule::{Fixed, FnOrMethod, Keyword};
use SymbolKind as K;

fn keyword_kind(word: &str) -> SymbolKind {
    match word {
        "class" | "record" | "object" | "actor" | "class_name" => K::Class,
        "interface" | "protocol" => K::Interface,
        "struct" | "union" | "cbuffer" | "extension" => K::Struct,
        "enum" => K::Enum,
        "trait" => K::Trait,
        "type" | "typealias" => K::TypeAlias,
        "const" | "static" => K::Constant,
        "var" | "let" => K::Variable,
        "mod" | "namespace" | "module" => K::Module,
        "signal" => K::Signal,
        _ => K::Class,
    }
}

static TS_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:declare[ \t]+)?(?:async[ \t]+)?function[ \t]*\*?[ \t]*([A-Za-z_$][\w$]*)", Fixed(K::Function)),
        rule(r"(?m)^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:declare[ \t]+)?(?:abstract[ \t]+)?(class|interface|enum|type|namespace|module)[ \t]+([A-Za-z_$][\w$]*)", Keyword),
        rule(r"(?m)^[ \t]*(?:export[ \t]+)?(?:declare[ \t]+)?const[ \t]+enum[ \t]+([A-Za-z_$][\w$]*)", Fixed(K::Enum)),
        // const foo = (...) => / const foo = async x =>
        rule(r"(?m)^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=[ \t]*(?:async[ \t]+)?(?:function\b|(?:\([^)\n]*\)|[A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=>)", Fixed(K::Function)),
        // top-level constants only (column 0) to avoid locals
        rule(r"(?m)^(?:export[ \t]+)?const[ \t]+([A-Za-z_$][\w$]*)", Fixed(K::Constant)),
        // class / object methods (indented)
        rule(r"(?m)^[ \t]+(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)[ \t]+)*\*?([A-Za-z_$#][\w$]*)[ \t]*(?:<[^>\n]*>)?[ \t]*\([^)\n]*\)[ \t]*(?::[^{\n;]+)?\{", Fixed(K::Method)),
    ]
});

static RUST_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r#"(?m)^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:(?:const|async|unsafe|extern(?:[ \t]+"[^"\n]*")?)[ \t]+)*fn[ \t]+([A-Za-z_]\w*)"#, FnOrMethod),
        rule(r"(?m)^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:unsafe[ \t]+)?(struct|enum|trait|type|union|mod)[ \t]+([A-Za-z_]\w*)", Keyword),
        rule(r"(?m)^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?(const|static)[ \t]+(?:mut[ \t]+)?([A-Za-z_]\w*)[ \t]*:", Keyword),
        rule(r"(?m)^[ \t]*macro_rules![ \t]*([A-Za-z_]\w*)", Fixed(K::Macro)),
    ]
});

static PY_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^[ \t]*(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)", FnOrMethod),
        rule(r"(?m)^[ \t]*class[ \t]+([A-Za-z_]\w*)", Fixed(K::Class)),
        rule(r"(?m)^([A-Z][A-Z0-9_]*)[ \t]*(?::[^=\n]+)?=[^=]", Fixed(K::Constant)),
    ]
});

static GO_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^func[ \t]+([A-Za-z_]\w*)", Fixed(K::Function)),
        rule(r"(?m)^func[ \t]*\([^)\n]*\)[ \t]*([A-Za-z_]\w*)", Fixed(K::Method)),
        rule(r"(?m)^[ \t]*type[ \t]+([A-Za-z_]\w*)[ \t]+struct\b", Fixed(K::Struct)),
        rule(r"(?m)^[ \t]*type[ \t]+([A-Za-z_]\w*)[ \t]+interface\b", Fixed(K::Interface)),
        rule(r"(?m)^[ \t]*type[ \t]+([A-Za-z_]\w*)[ \t]+(?:=[ \t]*)?[\w\[\]\*\.]+[ \t]*$", Fixed(K::TypeAlias)),
    ]
});

/// C-like function definition: `<type tokens> name(params) [const] [{]` on one line, no `;`.
const C_FUNCTION: &str = r"(?m)^[ \t]*(?:[A-Za-z_][\w:<>,\*&\[\]]*[ \t\*&]+)+\**&*([A-Za-z_~][\w:~]*)[ \t]*\([^;{}\n]*\)[ \t]*(?:const[ \t]*)?(?:noexcept[ \t]*)?(?:override[ \t]*)?(?:final[ \t]*)?(?::[^;{\n]*)?(?:\{[^\n]*)?$";

static C_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(C_FUNCTION, Fixed(K::Function)),
        rule(r"(?m)^[ \t]*(?:typedef[ \t]+)?(?:template[ \t]*<[^>\n]*>[ \t]*)?(struct|class|union|namespace)[ \t]+(?:[A-Z_]+_API[ \t]+)?([A-Za-z_]\w*)[ \t]*(?:final[ \t]*)?(?:[:{][^;\n]*)?$", Keyword),
        rule(r"(?m)^[ \t]*(?:typedef[ \t]+)?enum[ \t]+(?:class[ \t]+|struct[ \t]+)?([A-Za-z_]\w*)", Fixed(K::Enum)),
        rule(r"(?m)^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)", Fixed(K::Macro)),
    ]
});

const JVM_MODIFIERS: &str = "public|private|protected|internal|static|virtual|override|abstract|async|sealed|extern|unsafe|new|partial|final|synchronized|native|default|readonly|transient|strictfp";

static CS_JAVA_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(&r"(?m)^[ \t]*(?:\[[^\]\n]*\][ \t]*)*(?:(?:MODS)[ \t]+)*(?:@\w+[ \t]+)*(class|interface|struct|enum|record)[ \t]+([A-Za-z_]\w*)".replace("MODS", JVM_MODIFIERS), Keyword),
        // methods: [modifiers] ReturnType Name[<T>](params) ... (no `;` on the line)
        rule(&r"(?m)^[ \t]*(?:(?:MODS)[ \t]+)*(?:<[^>\n]*>[ \t]*)?[A-Za-z_][\w<>\[\],\.\?]*[ \t]+([A-Za-z_]\w*)[ \t]*(?:<[^>\n]*>)?[ \t]*\([^;\n]*\)[ \t]*(?:throws[^{;\n]*|where[^{;\n]*|:[^{;\n]*)?\{?[ \t]*$".replace("MODS", JVM_MODIFIERS), Fixed(K::Method)),
    ]
});

static KOTLIN_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^[ \t]*(?:(?:public|private|protected|internal|override|open|abstract|suspend|inline|operator|infix|tailrec|external)[ \t]+)*fun[ \t]+(?:<[^>\n]*>[ \t]*)?(?:[\w.]+\.)?([A-Za-z_]\w*)", FnOrMethod),
        rule(r"(?m)^[ \t]*(?:(?:public|private|protected|internal|open|abstract|sealed|data|enum|inner|annotation|value|companion)[ \t]+)*(class|interface|object|typealias)[ \t]+([A-Za-z_]\w*)", Keyword),
    ]
});

static SWIFT_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^[ \t]*(?:@\w+[ \t]+)*(?:(?:public|private|fileprivate|internal|open|static|class|override|final|mutating|nonmutating)[ \t]+)*func[ \t]+([A-Za-z_]\w*)", FnOrMethod),
        rule(r"(?m)^[ \t]*(?:@\w+[ \t]+)*(?:(?:public|private|fileprivate|internal|open|final|indirect)[ \t]+)*(class|struct|enum|protocol|extension|actor|typealias)[ \t]+([A-Za-z_]\w*)", Keyword),
    ]
});

static GD_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^[ \t]*(?:static[ \t]+)?func[ \t]+([A-Za-z_]\w*)", FnOrMethod),
        rule(r"(?m)^(class_name|class|signal|enum)[ \t]+([A-Za-z_]\w*)", Keyword),
        // top-level var/const, with optional annotations (@export, @onready, ...)
        rule(r"(?m)^(?:@\w+(?:\([^)\n]*\))?[ \t]+)*(?:onready[ \t]+|export(?:\([^)\n]*\))?[ \t]+)?(var|const)[ \t]+([A-Za-z_]\w*)", Keyword),
    ]
});

static LUA_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(r"(?m)^[ \t]*(?:local[ \t]+)?function[ \t]+([A-Za-z_][\w.:]*)", Fixed(K::Function)),
        rule(r"(?m)^[ \t]*(?:local[ \t]+)?([A-Za-z_][\w.]*)[ \t]*=[ \t]*function\b", Fixed(K::Function)),
    ]
});

static SHADER_RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    vec![
        rule(C_FUNCTION, Fixed(K::Function)),
        rule(r"(?m)^[ \t]*(struct|cbuffer)[ \t]+([A-Za-z_]\w*)", Keyword),
        rule(r"(?m)^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)", Fixed(K::Macro)),
    ]
});

fn rules_for_extension(ext: &str) -> Option<&'static [Rule]> {
    let rules: &'static LazyLock<Vec<Rule>> = match ext {
        "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts" => &TS_RULES,
        "rs" => &RUST_RULES,
        "py" | "pyw" | "pyi" => &PY_RULES,
        "go" => &GO_RULES,
        "c" | "h" | "cc" | "cpp" | "cxx" | "hpp" | "hh" | "hxx" | "inl" | "ino" | "m" | "mm" => &C_RULES,
        "cs" | "java" => &CS_JAVA_RULES,
        "kt" | "kts" => &KOTLIN_RULES,
        "swift" => &SWIFT_RULES,
        "gd" => &GD_RULES,
        "lua" => &LUA_RULES,
        "glsl" | "vert" | "frag" | "geom" | "comp" | "tesc" | "tese" | "hlsl" | "hlsli" | "fx"
        | "fxh" | "shader" | "cginc" | "compute" | "gdshader" | "metal" | "wgsl" => &SHADER_RULES,
        _ => return None,
    };
    Some(rules.as_slice())
}

/// Whether symbols can be extracted for a file extension (lowercase, no dot).
pub fn supports_extension(ext: &str) -> bool {
    rules_for_extension(ext).is_some()
}

/// Extract symbols from `content`, selecting rules by lowercase file extension.
pub fn extract_symbols(ext: &str, content: &str) -> Vec<Symbol> {
    let Some(rules) = rules_for_extension(ext) else {
        return Vec::new();
    };
    let lines = LineIndex::new(content);
    // (name byte offset, symbol) — dedup by offset so overlapping rules don't double-report.
    let mut found: Vec<(usize, Symbol)> = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for r in rules {
        for cap in r.re.captures_iter(content) {
            let (name_m, kind) = match r.kind {
                Keyword => match (cap.get(1), cap.get(2)) {
                    (Some(kw), Some(name)) => (name, keyword_kind(kw.as_str())),
                    _ => continue,
                },
                Fixed(k) => match cap.get(1) {
                    Some(name) => (name, k),
                    None => continue,
                },
                FnOrMethod => match cap.get(1) {
                    Some(name) => {
                        let line_start = lines.line_start(lines.line_of(cap.get(0).unwrap().start()));
                        let indented = matches!(content.as_bytes().get(line_start), Some(b' ' | b'\t'));
                        (name, if indented { K::Method } else { K::Function })
                    }
                    None => continue,
                },
            };
            let name = name_m.as_str();
            if is_keyword(name) || !seen.insert(name_m.start()) {
                continue;
            }
            let (line, column) = lines.position(name_m.start());
            found.push((name_m.start(), Symbol { name: name.to_string(), kind, line, column }));
            if found.len() >= MAX_SYMBOLS_PER_FILE {
                break;
            }
        }
    }
    found.sort_by_key(|(off, _)| *off);
    found.into_iter().map(|(_, s)| s).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(ext: &str, src: &str) -> Vec<(String, &'static str)> {
        extract_symbols(ext, src).into_iter().map(|s| (s.name, s.kind.as_str())).collect()
    }

    #[test]
    fn line_index_positions() {
        let text = "ab\ncd\r\n\nxé𝄞y\n";
        let li = LineIndex::new(text);
        assert_eq!(li.position(0), (1, 1));
        assert_eq!(li.position(1), (1, 2));
        assert_eq!(li.position(3), (2, 1));
        assert_eq!(li.position(7), (3, 1));
        // 'y' after 'x' (1 unit), 'é' (1 unit), '𝄞' (2 UTF-16 units) -> column 5
        let y = text.find('y').unwrap();
        assert_eq!(li.position(y), (4, 5));
        assert_eq!(li.line_range(1), (3, 5)); // "cd" without \r\n
        assert_eq!(li.line_count(), 5);
    }

    #[test]
    fn c_does_not_capture_if() {
        let src = "int main(int argc, char** argv) {\n  if (x) {\n  } else if (y) {\n  }\n  while (z) {\n  }\n  return foo(1);\n}\nstatic void helper(void)\n{\n}\nstruct Point {\n  int x;\n};\n";
        let syms = names("c", src);
        assert!(syms.contains(&("main".into(), "function")));
        assert!(syms.contains(&("helper".into(), "function")));
        assert!(syms.contains(&("Point".into(), "struct")));
        for bad in ["if", "while", "return", "foo", "else"] {
            assert!(!syms.iter().any(|(n, _)| n == bad), "captured {bad}: {syms:?}");
        }
    }

    #[test]
    fn typescript_symbols() {
        let src = "export class EditorManager {\n  private open(path: string): void {\n    if (x) {\n    }\n  }\n}\nexport function createWindow() {}\nexport const useStore = (a: number) => a;\nconst LIMIT = 5;\ninterface Props {}\ntype Id = string;\nexport enum Mode { A }\n";
        let syms = names("ts", src);
        assert!(syms.contains(&("EditorManager".into(), "class")));
        assert!(syms.contains(&("open".into(), "method")));
        assert!(syms.contains(&("createWindow".into(), "function")));
        assert!(syms.contains(&("useStore".into(), "function")));
        assert!(syms.contains(&("LIMIT".into(), "constant")));
        assert!(syms.contains(&("Props".into(), "interface")));
        assert!(syms.contains(&("Id".into(), "type")));
        assert!(syms.contains(&("Mode".into(), "enum")));
        assert!(!syms.iter().any(|(n, _)| n == "if"));
        // useStore must be reported once (arrow fn rule wins, constant rule deduped)
        assert_eq!(syms.iter().filter(|(n, _)| n == "useStore").count(), 1);
    }

    #[test]
    fn symbol_positions() {
        let src = "// header\n\npub struct Foo;\nimpl Foo {\n    pub fn bar(&self) {}\n}\n";
        let syms = extract_symbols("rs", src);
        let foo = syms.iter().find(|s| s.name == "Foo").unwrap();
        assert_eq!((foo.line, foo.column, foo.kind), (3, 12, K::Struct));
        let bar = syms.iter().find(|s| s.name == "bar").unwrap();
        assert_eq!((bar.line, bar.column, bar.kind), (5, 12, K::Method));
    }

    #[test]
    fn other_languages() {
        let py = names("py", "class A:\n    def m(self):\n        pass\n\ndef top():\n    pass\n");
        assert!(py.contains(&("A".into(), "class")) && py.contains(&("m".into(), "method")) && py.contains(&("top".into(), "function")));

        let go = names("go", "type S struct {}\nfunc (s *S) Run() {}\nfunc main() {}\n");
        assert!(go.contains(&("S".into(), "struct")) && go.contains(&("Run".into(), "method")) && go.contains(&("main".into(), "function")));

        let cs = names("cs", "public class Player : MonoBehaviour {\n    void Update() {\n        if (x) {\n        }\n    }\n    private int Health(int a)\n    {\n        return Foo(a);\n    }\n}\n");
        assert!(cs.contains(&("Player".into(), "class")) && cs.contains(&("Update".into(), "method")) && cs.contains(&("Health".into(), "method")), "{cs:?}");
        assert!(!cs.iter().any(|(n, _)| n == "if" || n == "Foo"));

        let gd = names("gd", "extends Node\nclass_name Player\nsignal died(reason)\n@export var speed := 10\nconst MAX = 3\nfunc _ready():\n\tvar local = 1\n");
        assert!(gd.contains(&("Player".into(), "class")) && gd.contains(&("died".into(), "signal")));
        assert!(gd.contains(&("speed".into(), "variable")) && gd.contains(&("MAX".into(), "constant")) && gd.contains(&("_ready".into(), "function")));
        assert!(!gd.iter().any(|(n, _)| n == "local"));

        let lua = names("lua", "local function helper()\nend\nfunction M.run()\nend\nM.stop = function() end\n");
        assert!(lua.contains(&("helper".into(), "function")) && lua.contains(&("M.run".into(), "function")) && lua.contains(&("M.stop".into(), "function")));

        let glsl = names("glsl", "struct Light { vec3 pos; };\nvec3 shade(vec3 n, Light l) {\n  if (x) {\n  }\n  return n;\n}\nvoid main() {\n}\n");
        assert!(glsl.contains(&("Light".into(), "struct")) && glsl.contains(&("shade".into(), "function")) && glsl.contains(&("main".into(), "function")));
        assert!(!glsl.iter().any(|(n, _)| n == "if"));

        let kt = names("kt", "data class User(val id: Int)\nfun main() {}\n");
        assert!(kt.contains(&("User".into(), "class")) && kt.contains(&("main".into(), "function")));

        let sw = names("swift", "struct View {\n  func body() {}\n}\n");
        assert!(sw.contains(&("View".into(), "struct")) && sw.contains(&("body".into(), "method")));
    }
}
