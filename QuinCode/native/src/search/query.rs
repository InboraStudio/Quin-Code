//! Query parsing (mode / prefix handling). Pure Rust, no napi types.

/// What a query searches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Files + symbols + content, mixed and ranked.
    All,
    Files,
    Symbols,
    Content,
}

impl Mode {
    /// Parse the JS `mode` option. Unknown values fall back to `All`.
    pub fn from_option(mode: Option<&str>) -> Mode {
        match mode.map(|m| m.trim().to_ascii_lowercase()).as_deref() {
            Some("files") | Some("file") => Mode::Files,
            Some("symbols") | Some("symbol") => Mode::Symbols,
            Some("content") | Some("text") => Mode::Content,
            _ => Mode::All,
        }
    }
}

/// Matching flags for a query.
#[derive(Debug, Clone, Default)]
pub struct QueryFlags {
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub regex: bool,
}

/// A query after prefix handling.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedQuery {
    pub mode: Mode,
    pub pattern: String,
}

/// Apply mode/prefix rules. Returns `None` when there is nothing to search for
/// (empty / whitespace-only query, or a bare prefix).
///
/// Prefixes are only interpreted in `Mode::All`: `@foo` -> symbols, `#foo` -> content.
/// In an explicit mode the query is taken literally (so `#include` can be searched as content).
/// File and symbol patterns are trimmed; content patterns keep inner/edge spaces unless the
/// whole pattern is whitespace.
pub fn parse_query(raw: &str, mode: Mode) -> Option<ParsedQuery> {
    let (mode, pattern) = match mode {
        Mode::All => {
            let t = raw.trim_start();
            if let Some(rest) = t.strip_prefix('@') {
                (Mode::Symbols, rest)
            } else if let Some(rest) = t.strip_prefix('#') {
                (Mode::Content, rest)
            } else {
                (Mode::All, raw)
            }
        }
        m => (m, raw),
    };
    if pattern.trim().is_empty() {
        return None;
    }
    let pattern = match mode {
        Mode::Content => pattern.trim_end_matches(['\r', '\n']).to_string(),
        _ => pattern.trim().to_string(),
    };
    Some(ParsedQuery { mode, pattern })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(raw: &str, mode: Mode) -> Option<(Mode, String)> {
        parse_query(raw, mode).map(|q| (q.mode, q.pattern))
    }

    #[test]
    fn prefixes_in_all_mode() {
        assert_eq!(p("@EditorManager", Mode::All), Some((Mode::Symbols, "EditorManager".into())));
        assert_eq!(p("#ipcMain.handle", Mode::All), Some((Mode::Content, "ipcMain.handle".into())));
        assert_eq!(p("  editor  ", Mode::All), Some((Mode::All, "editor".into())));
        assert_eq!(p("# two words", Mode::All), Some((Mode::Content, " two words".into())));
    }

    #[test]
    fn empty_queries() {
        assert_eq!(p("", Mode::All), None);
        assert_eq!(p("   \t", Mode::All), None);
        assert_eq!(p("@", Mode::All), None);
        assert_eq!(p("#  ", Mode::All), None);
        assert_eq!(p(" ", Mode::Content), None);
    }

    #[test]
    fn explicit_modes_are_literal() {
        assert_eq!(p("#include", Mode::Content), Some((Mode::Content, "#include".into())));
        assert_eq!(p("@foo", Mode::Files), Some((Mode::Files, "@foo".into())));
        assert_eq!(Mode::from_option(Some("symbols")), Mode::Symbols);
        assert_eq!(Mode::from_option(Some("CONTENT")), Mode::Content);
        assert_eq!(Mode::from_option(None), Mode::All);
        assert_eq!(Mode::from_option(Some("bogus")), Mode::All);
    }
}
