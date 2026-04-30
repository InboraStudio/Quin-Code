use crate::search::engine::{SearchIndex, FileEntry, SymbolData};
use ignore::WalkBuilder;
use rayon::prelude::*;
use std::path::{Path, PathBuf};
use std::fs;
use std::time::SystemTime;

/// Index a workspace directory
pub fn index_workspace(root: &Path, max_depth: Option<usize>) -> Result<SearchIndex, String> {
    if !root.exists() {
        return Err("Workspace path does not exist".to_string());
    }

    let mut index = SearchIndex::new(root.to_path_buf());
    
    // Build file walker with gitignore support
    let mut builder = WalkBuilder::new(root);
    builder
        .max_depth(max_depth)
        .hidden(false) // We'll filter hidden files manually
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .follow_links(false);

    // Collect all file paths first
    let paths: Vec<PathBuf> = builder
        .build()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.path().is_file())
        .map(|entry| entry.path().to_path_buf())
        .collect();

    // Index files in parallel
    let file_entries: Vec<(PathBuf, FileEntry)> = paths
        .par_iter()
        .filter_map(|path| {
            // Skip node_modules and hidden files
            let path_str = path.to_string_lossy();
            if path_str.contains("node_modules") || 
               path_str.contains(".git") ||
               path.file_name()?.to_string_lossy().starts_with('.') {
                return None;
            }

            // Get file metadata
            let metadata = fs::metadata(path).ok()?;
            
            // Skip very large files (>5MB)
            if metadata.len() > 5_000_000 {
                return None;
            }

            // Extract symbols if it's a source file
            let symbols = extract_file_symbols(path);

            let entry = FileEntry {
                path: path.clone(),
                size: metadata.len(),
                modified: metadata.modified().unwrap_or(SystemTime::now()),
                symbols,
                content_hash: calculate_hash(&path),
            };

            Some((path.clone(), entry))
        })
        .collect();

    // Update index with all files
    for (path, entry) in file_entries {
        index.update_file(path, entry);
    }

    index.indexing_complete = true;
    Ok(index)
}

/// Update a single file in the index
pub fn update_file_in_index(index: &mut SearchIndex, file_path: &Path) -> Result<(), String> {
    if !file_path.exists() {
        index.remove_file(file_path);
        return Ok(());
    }

    let metadata = fs::metadata(file_path)
        .map_err(|e| format!("Failed to read file metadata: {}", e))?;

    if metadata.len() > 5_000_000 {
        return Ok(()); // Skip large files
    }

    let symbols = extract_file_symbols(file_path);

    let entry = FileEntry {
        path: file_path.to_path_buf(),
        size: metadata.len(),
        modified: metadata.modified().unwrap_or(SystemTime::now()),
        symbols,
        content_hash: calculate_hash(file_path),
    };

    index.update_file(file_path.to_path_buf(), entry);
    Ok(())
}

/// Extract symbols from a file based on its type
fn extract_file_symbols(path: &Path) -> Vec<SymbolData> {
    use crate::search::symbol_extractor::extract_symbols;
    
    // Only extract symbols from source files
    if let Some(ext) = path.extension() {
        let ext_str = ext.to_string_lossy().to_lowercase();
        if matches!(ext_str.as_str(), "rs" | "ts" | "js" | "tsx" | "jsx" | "py" | "go" | "c" | "cpp" | "h" | "hpp") {
            if let Ok(content) = fs::read_to_string(path) {
                return extract_symbols(path, &content);
            }
        }
    }
    
    Vec::new()
}

/// Calculate a simple hash for file content
fn calculate_hash(path: &Path) -> u64 {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    
    // Hash file size and modification time as a proxy
    if let Ok(metadata) = fs::metadata(path) {
        metadata.len().hash(&mut hasher);
        if let Ok(modified) = metadata.modified() {
            modified.hash(&mut hasher);
        }
    }
    
    hasher.finish()
}
