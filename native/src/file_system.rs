use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;
use regex::Regex;
use ignore::WalkBuilder;
use rayon::prelude::*;

#[napi(object)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub children: Option<Vec<FileNode>>,
    pub expanded: Option<bool>,
}

#[napi(object)]
pub struct SearchOptions {
    pub max_depth: Option<u32>,
    pub case_sensitive: Option<bool>,
    pub include_hidden: Option<bool>,
    pub file_extensions: Option<Vec<String>>,
}

/// Fast directory tree reading with gitignore support
#[napi]
pub fn read_directory_tree(path: String, max_depth: Option<u32>) -> Result<Vec<FileNode>> {
    let depth = max_depth.unwrap_or(5);
    read_directory_tree_recursive(&path, 0, depth as usize)
}

fn read_directory_tree_recursive(
    dir_path: &str,
    current_depth: usize,
    max_depth: usize,
) -> Result<Vec<FileNode>> {
    if current_depth > max_depth {
        return Ok(vec![]);
    }

    let path = Path::new(dir_path);
    let entries = std::fs::read_dir(path).map_err(|e| {
        Error::from_reason(format!("Failed to read directory: {}", e))
    })?;

    let mut items: Vec<FileNode> = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|e| {
            Error::from_reason(format!("Failed to read entry: {}", e))
        })?;

        let file_name = entry.file_name();
        let name = file_name.to_string_lossy().to_string();

        // Skip hidden files and node_modules
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }

        let path = entry.path();
        let path_str = path.to_string_lossy().to_string();
        let is_directory = path.is_dir();

        let mut node = FileNode {
            name,
            path: path_str.clone(),
            is_directory,
            children: None,
            expanded: Some(current_depth == 0),
        };

        if is_directory {
            let children = read_directory_tree_recursive(&path_str, current_depth + 1, max_depth)?;
            node.children = Some(children);
        }

        items.push(node);
    }

    // Sort: folders first, then files, alphabetically
    items.sort_by(|a, b| {
        match (a.is_directory, b.is_directory) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        }
    });

    Ok(items)
}

/// Ultra-fast file search with regex support
#[napi]
pub fn fast_search(
    directory: String,
    pattern: String,
    options: Option<SearchOptions>,
) -> Result<Vec<String>> {
    let opts = options.unwrap_or(SearchOptions {
        max_depth: Some(10),
        case_sensitive: Some(false),
        include_hidden: Some(false),
        file_extensions: None,
    });

    let case_sensitive = opts.case_sensitive.unwrap_or(false);
    let include_hidden = opts.include_hidden.unwrap_or(false);
    let max_depth = opts.max_depth.unwrap_or(10);

    // Compile regex pattern
    let regex = if case_sensitive {
        Regex::new(&pattern)
    } else {
        Regex::new(&format!("(?i){}", pattern))
    }.map_err(|e| Error::from_reason(format!("Invalid regex pattern: {}", e)))?;

    // Use WalkBuilder for gitignore support
    let mut builder = WalkBuilder::new(&directory);
    builder
        .max_depth(Some(max_depth as usize))
        .hidden(!include_hidden)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true);

    let walker = builder.build();
    
    // Parallel search using rayon
    let results: Vec<String> = walker
        .filter_map(|entry| entry.ok())
        .par_bridge()
        .filter_map(|entry| {
            let path = entry.path();
            
            // Skip directories
            if path.is_dir() {
                return None;
            }

            let file_name = path.file_name()?.to_string_lossy();

            // Filter by file extension if specified
            if let Some(ref exts) = opts.file_extensions {
                if let Some(ext) = path.extension() {
                    let ext_str = ext.to_string_lossy().to_lowercase();
                    if !exts.iter().any(|e| e.to_lowercase() == ext_str) {
                        return None;
                    }
                } else {
                    return None;
                }
            }

            // Match against regex
            if regex.is_match(&file_name) {
                Some(path.to_string_lossy().to_string())
            } else {
                None
            }
        })
        .collect();

    Ok(results)
}

/// Count files in a directory (useful for progress bars)
#[napi]
pub fn count_files(directory: String, max_depth: Option<u32>) -> Result<u32> {
    let depth = max_depth.unwrap_or(10);
    
    let count = WalkDir::new(directory)
        .max_depth(depth as usize)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .count();

    Ok(count as u32)
}
