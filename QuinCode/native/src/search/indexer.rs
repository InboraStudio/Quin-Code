//! Workspace walking, exclusion rules and per-file analysis. Pure Rust, no napi types.

use crate::search::symbol_extractor::{extract_symbols, supports_extension, Symbol};
use ignore::{WalkBuilder, WalkState};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

/// Directory names that are never indexed, matched against PATH COMPONENTS relative to the
/// workspace root (never substrings of the absolute path).
pub const HARD_EXCLUDED_DIRS: &[&str] = &[
    "node_modules", ".git", "target", "dist", "build", "out", ".next", "__pycache__", "venv",
    ".venv", "Library", "Temp", "obj",
];
/// Hidden (dot) entries that are still indexed.
pub const ALLOWED_HIDDEN: &[&str] = &[".github", ".vscode"];
/// Hard cap on indexed files.
pub const MAX_FILES: usize = 200_000;
/// Files larger than this are indexed by name only (no content / symbols).
pub const MAX_CONTENT_FILE_SIZE: u64 = 2 * 1024 * 1024;
/// A NUL byte in this many leading bytes marks a file as binary.
pub const BINARY_SNIFF_BYTES: usize = 8 * 1024;

/// Whether a single path component (file or directory name) is excluded.
pub fn is_excluded_name(name: &str, is_dir: bool) -> bool {
    if is_dir && HARD_EXCLUDED_DIRS.contains(&name) {
        return true;
    }
    name.starts_with('.') && !ALLOWED_HIDDEN.contains(&name)
}

/// Whether a path RELATIVE to the workspace root is excluded (any directory component excluded,
/// or the file name itself is hidden).
pub fn is_excluded_rel(rel: &Path) -> bool {
    let comps: Vec<&str> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    let n = comps.len();
    comps.iter().enumerate().any(|(i, name)| is_excluded_name(name, i + 1 < n))
}

/// Relative path with `/` separators.
pub fn rel_string(rel: &Path) -> String {
    let mut out = String::new();
    for c in rel.components() {
        if let Component::Normal(s) = c {
            if !out.is_empty() {
                out.push('/');
            }
            out.push_str(&s.to_string_lossy());
        }
    }
    out
}

/// Lexically normalise a path (drop `.` and trailing separators). Does not touch the disk.
pub fn normalize_path(p: &Path) -> PathBuf {
    p.components().collect()
}

/// Lowercase extension of a relative path string.
pub fn extension_of(rel: &str) -> String {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    match name.rfind('.') {
        Some(i) if i > 0 => name[i + 1..].to_ascii_lowercase(),
        _ => String::new(),
    }
}

/// Index entry for one file. Persisted in the bincode cache.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    /// Path relative to the workspace root with `/` separators.
    pub rel: String,
    pub size: u64,
    /// Modification time in nanoseconds since the Unix epoch (0 if unknown).
    pub mtime_ns: u64,
    /// True when the file is a readable text file <= `MAX_CONTENT_FILE_SIZE` (searchable content).
    pub is_text: bool,
    pub symbols: Vec<Symbol>,
}

/// A file discovered by the walker.
#[derive(Debug, Clone)]
pub struct WalkedFile {
    pub rel: String,
    pub abs: PathBuf,
    pub size: u64,
    pub mtime_ns: u64,
}

pub fn mtime_ns(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0)
}

/// Walk a workspace honouring .gitignore / .ignore (also outside git repos), skipping hidden
/// entries (except `.github`, `.vscode`) and `HARD_EXCLUDED_DIRS`. Unreadable entries are
/// skipped. At most `MAX_FILES` files are returned, sorted by relative path.
pub fn walk_workspace(root: &Path) -> Vec<WalkedFile> {
    let out: Arc<Mutex<Vec<WalkedFile>>> = Arc::new(Mutex::new(Vec::new()));
    let count = Arc::new(AtomicUsize::new(0));
    let mut builder = WalkBuilder::new(root);
    builder
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .ignore(true)
        .parents(true)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let is_dir = e.file_type().is_some_and(|t| t.is_dir());
            match e.file_name().to_str() {
                Some(name) => !is_excluded_name(name, is_dir),
                None => true,
            }
        });

    /// Per-thread buffer, flushed into the shared vector when full and when dropped.
    struct Collector {
        out: Arc<Mutex<Vec<WalkedFile>>>,
        local: Vec<WalkedFile>,
    }
    impl Collector {
        fn flush(&mut self) {
            if !self.local.is_empty() {
                self.out.lock().unwrap_or_else(|e| e.into_inner()).append(&mut self.local);
            }
        }
    }
    impl Drop for Collector {
        fn drop(&mut self) {
            self.flush();
        }
    }

    builder.build_parallel().run(|| {
        let count = Arc::clone(&count);
        let root = root.to_path_buf();
        let mut collector = Collector { out: Arc::clone(&out), local: Vec::new() };
        Box::new(move |res| {
            let Ok(entry) = res else { return WalkState::Continue };
            if !entry.file_type().is_some_and(|t| t.is_file()) {
                return WalkState::Continue;
            }
            if count.fetch_add(1, Ordering::Relaxed) >= MAX_FILES {
                return WalkState::Quit;
            }
            let Ok(meta) = entry.metadata() else { return WalkState::Continue };
            let abs = entry.path().to_path_buf();
            let rel = match abs.strip_prefix(&root) {
                Ok(r) => rel_string(r),
                Err(_) => return WalkState::Continue,
            };
            collector.local.push(WalkedFile { rel, abs, size: meta.len(), mtime_ns: mtime_ns(&meta) });
            if collector.local.len() >= 512 {
                collector.flush();
            }
            WalkState::Continue
        })
    });
    // All visitors (and their collectors) have been dropped and flushed by now.
    let mut files = std::mem::take(&mut *out.lock().unwrap_or_else(|e| e.into_inner()));
    files.sort_by(|a, b| a.rel.cmp(&b.rel));
    files.truncate(MAX_FILES);
    files
}

/// Result of analysing one file: entry + its text (when it is a text file).
pub struct Analyzed {
    pub entry: FileEntry,
    pub text: Option<Arc<str>>,
}

/// Read a file (if small enough) and decide whether it is text.
pub fn read_text(abs: &Path, size: u64) -> Option<Arc<str>> {
    if size > MAX_CONTENT_FILE_SIZE {
        return None;
    }
    let bytes = fs::read(abs).ok()?;
    let sniff = &bytes[..bytes.len().min(BINARY_SNIFF_BYTES)];
    if sniff.contains(&0) {
        return None;
    }
    let text = match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
    };
    Some(Arc::from(text))
}

/// Fully analyse a file: read it, classify text/binary, extract symbols.
pub fn analyze(rel: String, abs: &Path, size: u64, mtime_ns: u64) -> Analyzed {
    let text = read_text(abs, size);
    let symbols = match &text {
        Some(t) => {
            let ext = extension_of(&rel);
            if supports_extension(&ext) {
                extract_symbols(&ext, t)
            } else {
                Vec::new()
            }
        }
        None => Vec::new(),
    };
    Analyzed {
        entry: FileEntry { rel, size, mtime_ns, is_text: text.is_some(), symbols },
        text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn component_based_excludes() {
        // Substrings of excluded names are NOT excluded.
        assert!(!is_excluded_rel(Path::new("src/distance.ts")));
        assert!(!is_excluded_rel(Path::new("builds/app/main.ts")));
        assert!(!is_excluded_rel(Path::new("src/targets/x.rs")));
        assert!(!is_excluded_rel(Path::new(".github/workflows/ci.yml")));
        assert!(!is_excluded_rel(Path::new(".vscode/settings.json")));
        assert!(!is_excluded_rel(Path::new("bin/tool.sh")));
        // A file literally named like an excluded dir is fine.
        assert!(!is_excluded_rel(Path::new("scripts/build")));
        // Excluded components.
        assert!(is_excluded_rel(Path::new("node_modules/react/index.js")));
        assert!(is_excluded_rel(Path::new("packages/a/node_modules/x.js")));
        assert!(is_excluded_rel(Path::new("dist/main.js")));
        assert!(is_excluded_rel(Path::new("native/target/release/x.so")));
        assert!(is_excluded_rel(Path::new(".git/HEAD")));
        assert!(is_excluded_rel(Path::new("Library/PackageCache/a.cs")));
        assert!(is_excluded_rel(Path::new("src/.env")));
        assert!(is_excluded_rel(Path::new(".idea/workspace.xml")));
    }

    #[test]
    fn walker_respects_excludes_relative_to_root() {
        let base = std::env::temp_dir().join(format!("qc_walk_{}", std::process::id()));
        // root itself lives under a directory named "build" -> must still be indexed
        let root = base.join("build").join("ws");
        let _ = fs::remove_dir_all(&base);
        for d in ["src", "node_modules/pkg", "dist", ".github/workflows", ".hidden", "ignored"] {
            fs::create_dir_all(root.join(d)).unwrap();
        }
        fs::write(root.join("src/distance.ts"), "export const d = 1;\n").unwrap();
        fs::write(root.join("src/blob.bin"), b"\x00\x01\x02").unwrap();
        fs::write(root.join("node_modules/pkg/index.js"), "x").unwrap();
        fs::write(root.join("dist/out.js"), "x").unwrap();
        fs::write(root.join(".github/workflows/ci.yml"), "on: push\n").unwrap();
        fs::write(root.join(".hidden/a.txt"), "x").unwrap();
        fs::write(root.join("ignored/a.txt"), "x").unwrap();
        fs::write(root.join(".gitignore"), "ignored/\n").unwrap();

        let rels: Vec<String> = walk_workspace(&root).into_iter().map(|f| f.rel).collect();
        assert_eq!(rels, vec![".github/workflows/ci.yml", "src/blob.bin", "src/distance.ts"]);

        let a = analyze("src/blob.bin".into(), &root.join("src/blob.bin"), 3, 0);
        assert!(!a.entry.is_text && a.text.is_none());
        let a = analyze("src/distance.ts".into(), &root.join("src/distance.ts"), 20, 0);
        assert!(a.entry.is_text && a.entry.symbols.iter().any(|s| s.name == "d"));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extensions() {
        assert_eq!(extension_of("a/b/Main.TS"), "ts");
        assert_eq!(extension_of(".github/x"), "");
        assert_eq!(extension_of("Makefile"), "");
    }
}
