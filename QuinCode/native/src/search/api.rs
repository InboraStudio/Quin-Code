//! napi bindings for workspace search. All heavy work runs in `AsyncTask`s on the libuv
//! threadpool; the sync functions (`updateIndexedFile`, `removeIndexedFile`, `dropIndex`) only
//! hold the global lock for a map lookup / small mutation.

use crate::search::cache::{load_cache, save_cache};
use crate::search::engine::{build_globset, FileUpdate, Hit, SearchIndex, SearchParams};
use crate::search::indexer::{normalize_path, rel_string};
use crate::search::query::{parse_query, Mode, QueryFlags};
use napi::bindgen_prelude::*;
use napi::{Env, Task};
use napi_derive::napi;
use std::collections::HashMap;
use std::path::{Path, PathBuf, MAIN_SEPARATOR};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

type IndexMap = HashMap<PathBuf, Arc<SearchIndex>>;

static INDEXES: LazyLock<Mutex<IndexMap>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// One build lock per root so concurrent index/search calls don't build twice.
static BUILD_LOCKS: LazyLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn root_key(workspace: &str) -> PathBuf {
    normalize_path(Path::new(workspace))
}

fn get_index(root: &Path) -> Option<Arc<SearchIndex>> {
    lock(&INDEXES).get(root).cloned()
}

fn build_lock(root: &Path) -> Arc<Mutex<()>> {
    lock(&BUILD_LOCKS).entry(root.to_path_buf()).or_default().clone()
}

/// Caller must hold the root's build lock.
fn build_locked(root: &Path) -> Result<Arc<SearchIndex>> {
    if !root.is_dir() {
        return Err(Error::from_reason(format!("Workspace is not a directory: {}", root.display())));
    }
    let previous = get_index(root).or_else(|| load_cache(root).map(Arc::new));
    let index = SearchIndex::build(root, previous.as_deref());
    drop(previous);
    let _ = save_cache(root, &index); // best effort
    let index = Arc::new(index);
    lock(&INDEXES).insert(root.to_path_buf(), index.clone());
    Ok(index)
}

fn ensure_index(root: &Path) -> Result<Arc<SearchIndex>> {
    if let Some(i) = get_index(root) {
        return Ok(i);
    }
    let bl = build_lock(root);
    let _g = lock(&bl);
    if let Some(i) = get_index(root) {
        return Ok(i); // built by someone else while we waited
    }
    build_locked(root)
}

// ---------------------------------------------------------------------------------------------
// indexWorkspace
// ---------------------------------------------------------------------------------------------

pub struct IndexTask {
    root: PathBuf,
}

impl Task for IndexTask {
    type Output = u32;
    type JsValue = u32;

    fn compute(&mut self) -> Result<u32> {
        let bl = build_lock(&self.root);
        let _g = lock(&bl);
        Ok(build_locked(&self.root)?.file_count() as u32)
    }

    fn resolve(&mut self, _env: Env, output: u32) -> Result<u32> {
        Ok(output)
    }
}

/// Build (or load from disk cache and refresh by mtime) the index for `workspace`.
/// Runs on the libuv threadpool. Resolves to the number of indexed files.
#[napi]
pub fn index_workspace(workspace: String) -> AsyncTask<IndexTask> {
    AsyncTask::new(IndexTask { root: root_key(&workspace) })
}

// ---------------------------------------------------------------------------------------------
// searchWorkspace
// ---------------------------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone, Default)]
pub struct SearchOptions {
    /// "all" (default) | "files" | "symbols" | "content"
    pub mode: Option<String>,
    pub case_sensitive: Option<bool>,
    pub whole_word: Option<bool>,
    pub regex: Option<bool>,
    /// Glob patterns relative to the workspace root (e.g. `src/**`, `*.ts`).
    pub include: Option<Vec<String>>,
    pub exclude: Option<Vec<String>>,
    /// Default 500.
    pub max_results: Option<u32>,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct SearchResult {
    /// "file" | "symbol" | "content"
    pub result_type: String,
    /// Absolute path (native separators).
    pub path: String,
    /// Path relative to the workspace root, always with `/` separators.
    pub relative_path: String,
    /// File name (file/content results) or symbol name (symbol results).
    pub name: String,
    /// Higher is better. Content results are 1.0 (ordered by path, then line).
    pub score: f64,
    /// 1-based line.
    pub line: Option<u32>,
    /// 1-based column in UTF-16 code units (Monaco column).
    pub column: Option<u32>,
    /// Trimmed line text (content results), max 240 chars, windowed to keep the match visible.
    pub preview: Option<String>,
    /// Lowercase symbol kind (symbol results).
    pub kind: Option<String>,
    /// UTF-16 offsets into `preview`: `preview.slice(matchStart, matchEnd)` is the match.
    pub match_start: Option<u32>,
    pub match_end: Option<u32>,
}

pub struct SearchTask {
    root: PathBuf,
    query: String,
    options: SearchOptions,
}

fn to_result(root: &Path, h: Hit) -> SearchResult {
    let mut abs = root.to_string_lossy().into_owned();
    if !abs.ends_with(MAIN_SEPARATOR) {
        abs.push(MAIN_SEPARATOR);
    }
    if MAIN_SEPARATOR == '/' {
        abs.push_str(&h.rel);
    } else {
        abs.push_str(&h.rel.replace('/', std::path::MAIN_SEPARATOR_STR));
    }
    SearchResult {
        result_type: h.kind.as_str().to_string(),
        path: abs,
        relative_path: h.rel,
        name: h.name,
        score: h.score,
        line: h.line,
        column: h.column,
        preview: h.preview,
        kind: h.symbol_kind.map(str::to_string),
        match_start: h.match_start,
        match_end: h.match_end,
    }
}

impl Task for SearchTask {
    type Output = Vec<SearchResult>;
    type JsValue = Vec<SearchResult>;

    fn compute(&mut self) -> Result<Vec<SearchResult>> {
        let o = &self.options;
        let Some(q) = parse_query(&self.query, Mode::from_option(o.mode.as_deref())) else {
            return Ok(Vec::new());
        };
        let params = SearchParams {
            flags: QueryFlags {
                case_sensitive: o.case_sensitive.unwrap_or(false),
                whole_word: o.whole_word.unwrap_or(false),
                regex: o.regex.unwrap_or(false),
            },
            include: build_globset(o.include.as_deref().unwrap_or_default()).map_err(Error::from_reason)?,
            exclude: build_globset(o.exclude.as_deref().unwrap_or_default()).map_err(Error::from_reason)?,
            max_results: o.max_results.unwrap_or(500).max(1) as usize,
        };
        let index = ensure_index(&self.root)?;
        let hits = index.search(&q, &params).map_err(Error::from_reason)?;
        Ok(hits.into_iter().map(|h| to_result(&index.root, h)).collect())
    }

    fn resolve(&mut self, _env: Env, output: Vec<SearchResult>) -> Result<Vec<SearchResult>> {
        Ok(output)
    }
}

/// Search a workspace (builds the index first if needed). Runs on the libuv threadpool.
/// Empty/whitespace queries resolve to `[]`. Rejects on invalid regex/glob in explicit modes.
#[napi]
pub fn search_workspace(
    workspace: String,
    query: String,
    options: Option<SearchOptions>,
) -> AsyncTask<SearchTask> {
    AsyncTask::new(SearchTask { root: root_key(&workspace), query, options: options.unwrap_or_default() })
}

// ---------------------------------------------------------------------------------------------
// Incremental maintenance (sync, cheap)
// ---------------------------------------------------------------------------------------------

fn apply_update(root: &Path, update: FileUpdate) {
    let mut map = lock(&INDEXES);
    if let Some(index) = map.get_mut(root) {
        // Clones only if a search currently holds a reference to this index.
        Arc::make_mut(index).apply(update);
    }
}

/// Re-stat and re-analyse one file (add/change). No-op if the workspace is not indexed or the
/// file is outside it. Excluded paths are removed instead.
#[napi]
pub fn update_indexed_file(workspace: String, file_path: String) {
    let root = root_key(&workspace);
    if get_index(&root).is_none() {
        return;
    }
    if let Some(update) = SearchIndex::analyze_path(&root, Path::new(&file_path)) {
        apply_update(&root, update);
    }
}

/// Remove a file (or a whole directory subtree) from the index.
#[napi]
pub fn remove_indexed_file(workspace: String, file_path: String) {
    let root = root_key(&workspace);
    let file = normalize_path(Path::new(&file_path));
    if let Ok(rel) = file.strip_prefix(&root) {
        let rel = rel_string(rel);
        if !rel.is_empty() {
            apply_update(&root, FileUpdate::Remove(rel));
        }
    }
}

/// Forget the in-memory index for a workspace (the disk cache is kept).
#[napi]
pub fn drop_index(workspace: String) {
    let root = root_key(&workspace);
    lock(&INDEXES).remove(&root);
    lock(&BUILD_LOCKS).remove(&root);
}
