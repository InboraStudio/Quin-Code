//! The in-memory search index and query execution. Pure Rust, no napi types
//! (the napi bindings live in `api.rs`).

use crate::search::content::ContentMatcher;
use crate::search::indexer::{
    analyze, is_excluded_rel, mtime_ns, normalize_path, read_text, rel_string, walk_workspace,
    FileEntry, MAX_CONTENT_FILE_SIZE,
};
use crate::search::query::{Mode, ParsedQuery, QueryFlags};
use crate::search::ranker::{make_matcher, score_file, score_symbol};
use fxhash::FxHashMap;
use globset::{GlobBuilder, GlobSet, GlobSetBuilder};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Bump when the on-disk format or extraction rules change (invalidates caches).
pub const INDEX_VERSION: u32 = 2;
/// File contents are kept in memory only if the total of all candidate files is below this.
pub const MAX_IN_MEMORY_CONTENT: u64 = 64 * 1024 * 1024;
/// Max content hits reported per file.
pub const MAX_HITS_PER_FILE: usize = 50;
/// Content files processed per parallel batch (allows early exit once enough hits exist).
const CONTENT_BATCH: usize = 512;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchIndex {
    pub version: u32,
    pub root: PathBuf,
    /// Keyed by relative path (`/` separators); ordered for deterministic results.
    pub files: BTreeMap<String, FileEntry>,
    /// Text of every text file, when the workspace is small enough. Not persisted.
    #[serde(skip)]
    pub contents: FxHashMap<String, Arc<str>>,
    #[serde(skip)]
    pub contents_in_memory: bool,
}

/// Change produced by analysing a single path (computed without holding any lock).
pub enum FileUpdate {
    Remove(String),
    Upsert(FileEntry, Option<Arc<str>>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HitKind {
    File,
    Symbol,
    Content,
}

impl HitKind {
    pub fn as_str(self) -> &'static str {
        match self {
            HitKind::File => "file",
            HitKind::Symbol => "symbol",
            HitKind::Content => "content",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Hit {
    pub kind: HitKind,
    pub rel: String,
    pub name: String,
    pub score: f64,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub preview: Option<String>,
    pub symbol_kind: Option<&'static str>,
    pub match_start: Option<u32>,
    pub match_end: Option<u32>,
}

/// Per-query options.
pub struct SearchParams {
    pub flags: QueryFlags,
    pub include: Option<GlobSet>,
    pub exclude: Option<GlobSet>,
    pub max_results: usize,
}

impl SearchParams {
    fn path_allowed(&self, rel: &str) -> bool {
        self.include.as_ref().is_none_or(|g| g.is_match(rel))
            && !self.exclude.as_ref().is_some_and(|g| g.is_match(rel))
    }
}

/// Build a GlobSet from user patterns (relative to the root). Each pattern also matches
/// everything below it, so `src` or `src/` selects a folder. Empty input -> `None`.
pub fn build_globset(patterns: &[String]) -> Result<Option<GlobSet>, String> {
    let mut b = GlobSetBuilder::new();
    let mut any = false;
    for raw in patterns {
        let p = raw.trim().trim_start_matches("./").trim_end_matches('/').replace('\\', "/");
        if p.is_empty() {
            continue;
        }
        for variant in [p.clone(), format!("{p}/**")] {
            let g = GlobBuilder::new(&variant)
                .case_insensitive(cfg!(windows) || cfg!(target_os = "macos"))
                .build()
                .map_err(|e| format!("Invalid glob '{raw}': {e}"))?;
            b.add(g);
        }
        any = true;
    }
    if !any {
        return Ok(None);
    }
    b.build().map(Some).map_err(|e| e.to_string())
}

impl SearchIndex {
    pub fn new(root: PathBuf) -> Self {
        Self {
            version: INDEX_VERSION,
            root,
            files: BTreeMap::new(),
            contents: FxHashMap::default(),
            contents_in_memory: false,
        }
    }

    pub fn file_count(&self) -> usize {
        self.files.len()
    }

    /// Walk `root` and build an index. Entries of `previous` whose size and mtime are unchanged
    /// are reused (symbols not re-extracted). Contents are kept in memory when the total size
    /// of candidate files is below `MAX_IN_MEMORY_CONTENT`.
    pub fn build(root: &Path, previous: Option<&SearchIndex>) -> SearchIndex {
        let walked = walk_workspace(root);
        let candidate_bytes: u64 =
            walked.iter().map(|f| f.size).filter(|&s| s <= MAX_CONTENT_FILE_SIZE).sum();
        let keep_contents = candidate_bytes <= MAX_IN_MEMORY_CONTENT;

        let analyzed: Vec<(FileEntry, Option<Arc<str>>)> = walked
            .into_par_iter()
            .map(|f| {
                if let Some(prev) = previous.and_then(|p| p.files.get(&f.rel)) {
                    if prev.size == f.size && prev.mtime_ns == f.mtime_ns && f.mtime_ns != 0 {
                        let text = if keep_contents && prev.is_text {
                            previous
                                .and_then(|p| p.contents.get(&f.rel).cloned())
                                .or_else(|| read_text(&f.abs, f.size))
                        } else {
                            None
                        };
                        return (prev.clone(), text);
                    }
                }
                let a = analyze(f.rel, &f.abs, f.size, f.mtime_ns);
                (a.entry, if keep_contents { a.text } else { None })
            })
            .collect();

        let mut index = SearchIndex::new(root.to_path_buf());
        index.contents_in_memory = keep_contents;
        for (entry, text) in analyzed {
            if let Some(t) = text {
                index.contents.insert(entry.rel.clone(), t);
            }
            index.files.insert(entry.rel.clone(), entry);
        }
        index
    }

    /// Analyse one absolute path relative to `root`. `None` if it is outside the root.
    pub fn analyze_path(root: &Path, file: &Path) -> Option<FileUpdate> {
        let file = normalize_path(file);
        let rel_path = file.strip_prefix(root).ok()?;
        let rel = rel_string(rel_path);
        if rel.is_empty() {
            return None;
        }
        if is_excluded_rel(rel_path) {
            return Some(FileUpdate::Remove(rel));
        }
        match fs::metadata(&file) {
            Ok(meta) if meta.is_file() => {
                let a = analyze(rel, &file, meta.len(), mtime_ns(&meta));
                Some(FileUpdate::Upsert(a.entry, a.text))
            }
            // Directory or missing: drop the path and anything below it.
            _ => Some(FileUpdate::Remove(rel)),
        }
    }

    pub fn apply(&mut self, update: FileUpdate) {
        match update {
            FileUpdate::Upsert(entry, text) => {
                match text {
                    Some(t) if self.contents_in_memory => {
                        self.contents.insert(entry.rel.clone(), t);
                    }
                    _ => {
                        self.contents.remove(&entry.rel);
                    }
                }
                self.files.insert(entry.rel.clone(), entry);
            }
            FileUpdate::Remove(rel) => self.remove(&rel),
        }
    }

    /// Remove a file, or a whole directory subtree, by relative path.
    pub fn remove(&mut self, rel: &str) {
        self.files.remove(rel);
        self.contents.remove(rel);
        let prefix = format!("{rel}/");
        let doomed: Vec<String> =
            self.files.range(prefix.clone()..).take_while(|(k, _)| k.starts_with(&prefix)).map(|(k, _)| k.clone()).collect();
        for k in doomed {
            self.files.remove(&k);
            self.contents.remove(&k);
        }
    }

    // -----------------------------------------------------------------------------------------
    // Search
    // -----------------------------------------------------------------------------------------

    pub fn search(&self, q: &ParsedQuery, params: &SearchParams) -> Result<Vec<Hit>, String> {
        let max = params.max_results.max(1);
        let mut hits = match q.mode {
            Mode::Files => self.search_files(&q.pattern, params, max),
            Mode::Symbols => self.search_symbols(&q.pattern, params, max),
            Mode::Content => self.search_content(&q.pattern, params, max)?,
            Mode::All => {
                // Fuzzy matches (files + symbols) rank first, by score; content hits follow in
                // path/line order. Content always gets at least half of the budget.
                let fuzzy_cap = max.div_ceil(2);
                let mut fuzzy = self.search_files(&q.pattern, params, fuzzy_cap);
                fuzzy.extend(self.search_symbols(&q.pattern, params, fuzzy_cap));
                sort_by_score(&mut fuzzy);
                fuzzy.truncate(fuzzy_cap);
                // In mixed mode an invalid regex just yields no content hits.
                let content = self.search_content(&q.pattern, params, max - fuzzy.len()).unwrap_or_default();
                fuzzy.extend(content);
                fuzzy
            }
        };
        hits.truncate(max);
        Ok(hits)
    }

    fn search_files(&self, pattern: &str, params: &SearchParams, max: usize) -> Vec<Hit> {
        let cs = params.flags.case_sensitive;
        let entries: Vec<&FileEntry> = self.files.values().collect();
        let mut hits: Vec<Hit> = entries
            .par_iter()
            .with_min_len(1024)
            .map_init(
                || make_matcher(cs),
                |m, e| {
                    if !params.path_allowed(&e.rel) {
                        return None;
                    }
                    let score = score_file(m, &e.rel, pattern, cs)?;
                    Some(Hit {
                        kind: HitKind::File,
                        rel: e.rel.clone(),
                        name: e.rel.rsplit('/').next().unwrap_or(&e.rel).to_string(),
                        score,
                        line: None,
                        column: None,
                        preview: None,
                        symbol_kind: None,
                        match_start: None,
                        match_end: None,
                    })
                },
            )
            .flatten()
            .collect();
        sort_by_score(&mut hits);
        hits.truncate(max);
        hits
    }

    fn search_symbols(&self, pattern: &str, params: &SearchParams, max: usize) -> Vec<Hit> {
        let cs = params.flags.case_sensitive;
        let entries: Vec<&FileEntry> = self.files.values().filter(|e| !e.symbols.is_empty()).collect();
        let mut hits: Vec<Hit> = entries
            .par_iter()
            .with_min_len(64)
            .map_init(
                || make_matcher(cs),
                |m, e| {
                    if !params.path_allowed(&e.rel) {
                        return Vec::new();
                    }
                    e.symbols
                        .iter()
                        .filter_map(|s| {
                            let score = score_symbol(m, &s.name, pattern, cs)?;
                            Some(Hit {
                                kind: HitKind::Symbol,
                                rel: e.rel.clone(),
                                name: s.name.clone(),
                                score,
                                line: Some(s.line),
                                column: Some(s.column),
                                preview: None,
                                symbol_kind: Some(s.kind.as_str()),
                                match_start: None,
                                match_end: None,
                            })
                        })
                        .collect::<Vec<_>>()
                },
            )
            .flatten()
            .collect();
        sort_by_score(&mut hits);
        hits.truncate(max);
        hits
    }

    fn search_content(&self, pattern: &str, params: &SearchParams, max: usize) -> Result<Vec<Hit>, String> {
        if max == 0 {
            return Ok(Vec::new());
        }
        let matcher = ContentMatcher::new(pattern, &params.flags)?;
        let candidates: Vec<&FileEntry> =
            self.files.values().filter(|e| e.is_text && params.path_allowed(&e.rel)).collect();
        let mut out: Vec<Hit> = Vec::new();
        for batch in candidates.chunks(CONTENT_BATCH) {
            let found: Vec<Vec<Hit>> = batch
                .par_iter()
                .map(|e| {
                    let disk;
                    let text: &str = match self.contents.get(&e.rel) {
                        Some(t) => t,
                        None => {
                            disk = read_text(&self.abs_path(&e.rel), e.size);
                            match &disk {
                                Some(t) => t,
                                None => return Vec::new(),
                            }
                        }
                    };
                    let name = e.rel.rsplit('/').next().unwrap_or(&e.rel);
                    matcher
                        .find_lines(text, MAX_HITS_PER_FILE)
                        .into_iter()
                        .map(|h| Hit {
                            kind: HitKind::Content,
                            rel: e.rel.clone(),
                            name: name.to_string(),
                            score: 1.0,
                            line: Some(h.line),
                            column: Some(h.column),
                            preview: Some(h.preview),
                            symbol_kind: None,
                            match_start: Some(h.match_start),
                            match_end: Some(h.match_end),
                        })
                        .collect()
                })
                .collect();
            out.extend(found.into_iter().flatten());
            if out.len() >= max {
                break;
            }
        }
        out.truncate(max);
        Ok(out)
    }

    pub fn abs_path(&self, rel: &str) -> PathBuf {
        let mut p = self.root.clone();
        for part in rel.split('/') {
            p.push(part);
        }
        p
    }
}

fn sort_by_score(hits: &mut [Hit]) {
    hits.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.rel.len().cmp(&b.rel.len()))
            .then_with(|| a.rel.cmp(&b.rel))
            .then_with(|| a.line.cmp(&b.line))
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::query::parse_query;

    fn params(flags: QueryFlags) -> SearchParams {
        SearchParams { flags, include: None, exclude: None, max_results: 500 }
    }

    fn fixture(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("qc_engine_{}_{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("node_modules/x")).unwrap();
        fs::write(
            root.join("src/editor.ts"),
            "export class EditorManager {\n  open() {\n    ipcMain.handle('a', f);\n  }\n}\nipcMain.handle('b', g);\n",
        )
        .unwrap();
        fs::write(root.join("src/distance.ts"), "const dist = 1; // distance\n").unwrap();
        fs::write(root.join("node_modules/x/editor.ts"), "ipcMain.handle('c')\n").unwrap();
        root
    }

    #[test]
    fn end_to_end_search() {
        let root = fixture("e2e");
        let idx = SearchIndex::build(&root, None);
        assert_eq!(idx.file_count(), 2);
        assert!(idx.contents_in_memory);
        let p = params(QueryFlags::default());

        let q = parse_query("#ipcMain.handle", Mode::All).unwrap();
        let hits = idx.search(&q, &p).unwrap();
        assert_eq!(hits.iter().map(|h| h.line.unwrap()).collect::<Vec<_>>(), vec![3, 6]);
        assert!(hits.iter().all(|h| h.rel == "src/editor.ts"));
        assert_eq!(hits[0].column, Some(5));

        let q = parse_query("@EditorManager", Mode::All).unwrap();
        let hits = idx.search(&q, &p).unwrap();
        assert_eq!(hits[0].name, "EditorManager");
        assert_eq!(hits[0].symbol_kind, Some("class"));
        assert_eq!((hits[0].line, hits[0].column), (Some(1), Some(14)));

        let q = parse_query("editor", Mode::All).unwrap();
        let hits = idx.search(&q, &p).unwrap();
        assert_eq!(hits[0].kind, HitKind::File);
        assert_eq!(hits[0].rel, "src/editor.ts");

        // whole word: "dist" matches only the identifier, not "distance"
        let ww = params(QueryFlags { whole_word: true, ..Default::default() });
        let q = parse_query("dist", Mode::Content).unwrap();
        let hits = idx.search(&q, &ww).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].column, Some(7));

        // include / exclude globs
        let mut inc = params(QueryFlags::default());
        inc.include = build_globset(&["*.ts".into()]).unwrap();
        inc.exclude = build_globset(&["src/editor.ts".into()]).unwrap();
        let q = parse_query("ipcMain", Mode::Content).unwrap();
        assert!(idx.search(&q, &inc).unwrap().is_empty());

        // invalid regex is an error in content mode
        let re = params(QueryFlags { regex: true, ..Default::default() });
        assert!(idx.search(&parse_query("(", Mode::Content).unwrap(), &re).is_err());

        // incremental update + remove + refresh reuse
        fs::write(root.join("src/new.rs"), "pub fn brand_new() {}\n").unwrap();
        let mut idx2 = idx.clone();
        let up = SearchIndex::analyze_path(&root, &root.join("src/new.rs")).unwrap();
        idx2.apply(up);
        let q = parse_query("@brand_new", Mode::All).unwrap();
        assert_eq!(idx2.search(&q, &p).unwrap()[0].symbol_kind, Some("function"));
        idx2.remove("src");
        assert_eq!(idx2.file_count(), 0);
        let rebuilt = SearchIndex::build(&root, Some(&idx));
        assert_eq!(rebuilt.file_count(), 3);
        let _ = fs::remove_dir_all(&root);
    }
}
