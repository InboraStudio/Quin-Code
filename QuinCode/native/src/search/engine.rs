use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::path::{Path, PathBuf};

use std::time::SystemTime;
use fxhash::FxHashMap;
use serde::{Serialize, Deserialize};

use crate::search::query::*;
// Imports fixed
use crate::search::query::*;
use crate::search::indexer::*;
use crate::search::ranker::*;
use crate::search::symbol_extractor::*;

/// Symbol kinds supported for search
#[napi]
#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum SymbolKind {
    Function,
    Class,
    Interface,
    Struct,
    Enum,
    Trait,
    Constant,
    Variable,
    Method,
}

/// Symbol information for search results
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Symbol {
    pub name: String,
    pub kind: String, // Serialized SymbolKind
    pub file_path: String,
    pub line: u32,
    pub column: u32,
}

/// File entry in the search index
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub path: PathBuf,
    pub size: u64,
    pub modified: SystemTime,
    pub symbols: Vec<SymbolData>,
    pub content_hash: u64,
}

/// Internal symbol data (not exposed to JS)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SymbolData {
    pub name: String,
    pub kind: SymbolKind,
    pub line: u32,
    pub column: u32,
}

/// Search result types
#[napi]
#[derive(Debug)]
pub enum SearchResultType {
    File,
    Symbol,
    Content,
}

/// Search result for JS
#[napi(object)]
#[derive(Debug, Clone)]
pub struct SearchResult {
    pub result_type: String,
    pub path: String,
    pub name: String,
    pub score: f64,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub preview: Option<String>,
    pub kind: Option<String>,
}

/// Main search index structure
#[derive(Debug, Serialize, Deserialize)]
pub struct SearchIndex {
    pub workspace_root: PathBuf,
    pub files: FxHashMap<PathBuf, FileEntry>,
    pub symbols: Vec<SymbolData>,
    pub symbol_map: FxHashMap<String, Vec<(PathBuf, usize)>>, // name -> [(file, index)]
    pub indexing_complete: bool,
    pub file_count: usize,
    pub last_updated: SystemTime,
}

impl SearchIndex {
    pub fn new(workspace_root: PathBuf) -> Self {
        Self {
            workspace_root,
            files: FxHashMap::default(),
            symbols: Vec::new(),
            symbol_map: FxHashMap::default(),
            indexing_complete: false,
            file_count: 0,
            last_updated: SystemTime::now(),
        }
    }

    /// Add or update a file in the index
    pub fn update_file(&mut self, path: PathBuf, entry: FileEntry) {
        // Remove old symbols for this file
        self.remove_file_symbols(&path);

        // Add new symbols
        for (idx, symbol) in entry.symbols.iter().enumerate() {
            let symbol_entry = self.symbol_map.entry(symbol.name.clone()).or_insert_with(Vec::new);
            symbol_entry.push((path.clone(), self.symbols.len()));
            self.symbols.push(symbol.clone());
        }

        // Update file entry
        let is_new = !self.files.contains_key(&path);
        self.files.insert(path, entry);
        
        if is_new {
            self.file_count += 1;
        }
        
        self.last_updated = SystemTime::now();
    }

    /// Remove a file from the index
    pub fn remove_file(&mut self, path: &Path) {
        if self.files.remove(path).is_some() {
            self.file_count = self.file_count.saturating_sub(1);
            self.remove_file_symbols(path);
            self.last_updated = SystemTime::now();
        }
    }

    /// Remove all symbols associated with a file
    fn remove_file_symbols(&mut self, path: &Path) {
        self.symbol_map.retain(|_, entries| {
            entries.retain(|(file_path, _)| file_path != path);
            !entries.is_empty()
        });
    }

    /// Search for files by name/path
    pub fn search_files(&self, query: &Query) -> Vec<SearchResult> {
        use fuzzy_matcher::FuzzyMatcher;
        use fuzzy_matcher::skim::SkimMatcherV2;

        let matcher = SkimMatcherV2::default();
        let pattern = &query.pattern;
        let case_sensitive = query.case_sensitive;

        let mut results: Vec<SearchResult> = self.files
            .keys()
            .filter_map(|path| {
                let file_name = path.file_name()?.to_string_lossy();
                let path_str = path.to_string_lossy();

                // Fuzzy match against filename
                let match_score = if case_sensitive {
                    matcher.fuzzy_match(&file_name, pattern)
                } else {
                    matcher.fuzzy_match(&file_name.to_lowercase(), &pattern.to_lowercase())
                };

                if let Some(score) = match_score {
                    Some(SearchResult {
                        result_type: "file".to_string(),
                        path: path_str.to_string(),
                        name: file_name.to_string(),
                        score: score as f64,
                        line: None,
                        column: None,
                        preview: None,
                        kind: None,
                    })
                } else {
                    None
                }
            })
            .collect();

        // Sort by score
        results.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));

        // Limit results
        results.truncate(query.max_results);
        results
    }

    /// Search for symbols
    pub fn search_symbols(&self, query: &Query) -> Vec<SearchResult> {
        use fuzzy_matcher::FuzzyMatcher;
        use fuzzy_matcher::skim::SkimMatcherV2;

        let matcher = SkimMatcherV2::default();
        let pattern = &query.pattern;
        let case_sensitive = query.case_sensitive;

        let mut results: Vec<SearchResult> = Vec::new();

        for (symbol_name, locations) in &self.symbol_map {
            let match_score = if case_sensitive {
                matcher.fuzzy_match(symbol_name, pattern)
            } else {
                matcher.fuzzy_match(&symbol_name.to_lowercase(), &pattern.to_lowercase())
            };

            if let Some(score) = match_score {
                for (file_path, symbol_idx) in locations {
                    if let Some(symbol) = self.symbols.get(*symbol_idx) {
                        results.push(SearchResult {
                            result_type: "symbol".to_string(),
                            path: file_path.to_string_lossy().to_string(),
                            name: symbol.name.clone(),
                            score: score as f64,
                            line: Some(symbol.line),
                            column: Some(symbol.column),
                            preview: None,
                            kind: Some(format!("{:?}", symbol.kind)),
                        });
                    }
                }
            }
        }

        // Sort by score
        results.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));

        // Limit results
        results.truncate(query.max_results);
        results
    }

    /// Search content (simplified for now - full implementation would use inverted index)
    pub fn search_content(&self, query: &Query) -> Vec<SearchResult> {
        use rayon::prelude::*;
        use std::fs;

        let pattern = &query.pattern;
        let case_sensitive = query.case_sensitive;
        
        let results: Vec<SearchResult> = self.files
            .par_iter()
            .filter_map(|(path, _entry)| {
                // Skip large files
                if let Ok(metadata) = fs::metadata(path) {
                    if metadata.len() > 1_000_000 {
                        return None;
                    }
                }

                // Read file content
                let content = fs::read_to_string(path).ok()?;
                
                // Search for pattern in content
                let search_content = if case_sensitive { content.clone() } else { content.to_lowercase() };
                let search_pattern = if case_sensitive { pattern.clone() } else { pattern.to_lowercase() };

                if search_content.contains(&search_pattern) {
                    // Find the line with the match
                    for (line_num, line) in content.lines().enumerate() {
                        let search_line = if case_sensitive { line.to_string() } else { line.to_lowercase() };
                        if search_line.contains(&search_pattern) {
                            return Some(SearchResult {
                                result_type: "content".to_string(),
                                path: path.to_string_lossy().to_string(),
                                name: path.file_name()?.to_string_lossy().to_string(),
                                score: 100.0, // Could be improved with TF-IDF
                                line: Some(line_num as u32 + 1),
                                column: None,
                                preview: Some(line.trim().to_string()),
                                kind: None,
                            });
                        }
                    }
                }
                None
            })
            .collect();
            
        // Truncate results after collection
        let mut final_results = results;
        final_results.truncate(query.max_results);
        final_results
    }
}

/// Initialize a search index for a workspace (exposed to JS)
#[napi]
pub fn init_search_index(workspace_path: String) -> Result<String> {
    let path = PathBuf::from(workspace_path);
    
    if !path.exists() {
        return Err(Error::from_reason("Workspace path does not exist"));
    }

    // Create a new index
    let index = SearchIndex::new(path.clone());
    
    // Store in cache for later use
    // For now, just return success - full implementation would store in global state
    Ok(format!("Index initialized for {:?}", path))
}

/// Execute a search query (exposed to JS)
#[napi]
pub fn execute_search(
    workspace_path: String,
    query_str: String,
    options: Option<SearchOptions>,
) -> Result<Vec<SearchResult>> {
    let workspace = PathBuf::from(workspace_path);
    
    // Parse query
    let query = Query::parse(&query_str, options);
    
    // Build temporary index (TODO: use cached index)
    // Build recursive index (TODO: use cached index)
    let mut index = SearchIndex::new(workspace.clone());
    
    // Recursive walk using walkdir
    use walkdir::WalkDir;
    
    // Basic exclusions (node_modules, target, .git) - simpler than full .gitignore for now
    // In a full implementation, we'd use the `ignore` crate's WalkBuilder
    let walker = WalkDir::new(&workspace).into_iter();
    
    for entry in walker.filter_map(|e| e.ok()) {
        let path = entry.path();
        
        // Skip directories and common ignored folders
        if path.is_file() {
            let path_str = path.to_string_lossy();
            if path_str.contains("node_modules") || 
               path_str.contains(".git") || 
               path_str.contains("target") ||
               path_str.contains("dist") ||
               path_str.contains("build") ||
               path_str.ends_with(".safetensors") {
                continue;
            }

            if let Ok(metadata) = entry.metadata() {
                // Skip large files (> 2MB) for performance
                if metadata.len() > 2 * 1024 * 1024 {
                    continue; // Skip large files
                }

                let file_entry = FileEntry {
                    path: path.to_path_buf(),
                    size: metadata.len(),
                    modified: metadata.modified().unwrap_or(SystemTime::now()),
                    symbols: Vec::new(),
                    content_hash: 0,
                };
                index.update_file(path.to_path_buf(), file_entry);
            }
        }
    }
    
    // Execute search based on mode
    let results = match query.mode {
        SearchMode::File => index.search_files(&query),
        SearchMode::Symbol => index.search_symbols(&query),
        SearchMode::Content => index.search_content(&query),
        SearchMode::All => {
            let mut all_results = Vec::new();
            all_results.extend(index.search_files(&query));
            all_results.extend(index.search_symbols(&query));
            all_results.extend(index.search_content(&query));
            all_results.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
            all_results.truncate(query.max_results);
            all_results
        }
    };
    
    Ok(results)
}
