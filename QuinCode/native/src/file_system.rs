use ignore::WalkBuilder;
use napi::bindgen_prelude::*;
use napi_derive::napi;
use rayon::prelude::*;
use regex::RegexBuilder;
use std::path::Path;
use walkdir::WalkDir;

#[napi(object)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub children: Option<Vec<FileNode>>,
    pub expanded: Option<bool>,
}

/// Options for `fastSearch` (renamed from `SearchOptions` to avoid clashing with the
/// workspace-search options object).
#[napi(object)]
pub struct FastSearchOptions {
    pub max_depth: Option<u32>,
    pub case_sensitive: Option<bool>,
    pub include_hidden: Option<bool>,
    pub file_extensions: Option<Vec<String>>,
}

/// Directory tree (hidden entries and node_modules skipped). Unreadable directories/entries
/// are skipped instead of failing the whole call; only an unreadable ROOT is an error.
#[napi]
pub fn read_directory_tree(path: String, max_depth: Option<u32>) -> Result<Vec<FileNode>> {
    let depth = max_depth.unwrap_or(5) as usize;
    let entries = std::fs::read_dir(&path)
        .map_err(|e| Error::from_reason(format!("Failed to read directory {path}: {e}")))?;
    Ok(collect_children(entries, 0, depth))
}

fn read_tree_recursive(dir: &Path, current_depth: usize, max_depth: usize) -> Vec<FileNode> {
    if current_depth > max_depth {
        return Vec::new();
    }
    match std::fs::read_dir(dir) {
        Ok(entries) => collect_children(entries, current_depth, max_depth),
        Err(_) => Vec::new(), // EACCES etc.: show the folder as empty
    }
}

fn collect_children(entries: std::fs::ReadDir, current_depth: usize, max_depth: usize) -> Vec<FileNode> {
    let mut items: Vec<FileNode> = entries
        .filter_map(|e| e.ok())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "node_modules" {
                return None;
            }
            let path = entry.path();
            // follows symlinks; broken links count as files
            let is_directory = path.is_dir();
            let children = is_directory.then(|| read_tree_recursive(&path, current_depth + 1, max_depth));
            Some(FileNode {
                name,
                path: path.to_string_lossy().to_string(),
                is_directory,
                children,
                expanded: Some(current_depth == 0),
            })
        })
        .collect();

    // folders first, then files, alphabetically (case-insensitive)
    items.sort_by(|a, b| match (a.is_directory, b.is_directory) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    items
}

/// File-name regex search (gitignore aware). Unreadable entries are skipped.
#[napi]
pub fn fast_search(
    directory: String,
    pattern: String,
    options: Option<FastSearchOptions>,
) -> Result<Vec<String>> {
    let opts = options.unwrap_or(FastSearchOptions {
        max_depth: Some(10),
        case_sensitive: Some(false),
        include_hidden: Some(false),
        file_extensions: None,
    });

    let regex = RegexBuilder::new(&pattern)
        .case_insensitive(!opts.case_sensitive.unwrap_or(false))
        .build()
        .map_err(|e| Error::from_reason(format!("Invalid regex pattern: {e}")))?;

    let mut builder = WalkBuilder::new(&directory);
    builder
        .max_depth(Some(opts.max_depth.unwrap_or(10) as usize))
        .hidden(!opts.include_hidden.unwrap_or(false))
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true);

    let exts: Option<Vec<String>> =
        opts.file_extensions.map(|v| v.iter().map(|e| e.trim_start_matches('.').to_lowercase()).collect());

    let results: Vec<String> = builder
        .build()
        .filter_map(|entry| entry.ok())
        .par_bridge()
        .filter_map(|entry| {
            if !entry.file_type().is_some_and(|t| t.is_file()) {
                return None;
            }
            let path = entry.path();
            let file_name = path.file_name()?.to_string_lossy();
            if let Some(ref exts) = exts {
                let ext = path.extension()?.to_string_lossy().to_lowercase();
                if !exts.contains(&ext) {
                    return None;
                }
            }
            regex.is_match(&file_name).then(|| path.to_string_lossy().to_string())
        })
        .collect();

    Ok(results)
}

/// Count files in a directory (unreadable entries skipped).
#[napi]
pub fn count_files(directory: String, max_depth: Option<u32>) -> Result<u32> {
    let count = WalkDir::new(directory)
        .max_depth(max_depth.unwrap_or(10) as usize)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .count();
    Ok(count as u32)
}
