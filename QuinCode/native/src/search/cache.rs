use crate::search::engine::SearchIndex;
use std::path::{Path, PathBuf};
use std::fs;
use std::io;

/// Get cache directory for search indexes
fn get_cache_dir() -> io::Result<PathBuf> {
    let cache_root = dirs::cache_dir()
        .or_else(|| dirs::data_local_dir())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Cache directory not found"))?;
    
    let cache_dir = cache_root.join("QuinCode").join("search-cache");
    fs::create_dir_all(&cache_dir)?;
    Ok(cache_dir)
}

/// Generate cache file path for a workspace
fn get_cache_path(workspace: &Path) -> io::Result<PathBuf> {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let cache_dir = get_cache_dir()?;
    
    // Hash workspace path to create unique cache filename
    let mut hasher = DefaultHasher::new();
    workspace.to_string_lossy().hash(&mut hasher);
    let hash = hasher.finish();
    
    let cache_file = cache_dir.join(format!("index_{:x}.bin", hash));
    Ok(cache_file)
}

/// Load search index from disk cache
pub fn load_cache(workspace: &Path) -> Option<SearchIndex> {
    let cache_path = get_cache_path(workspace).ok()?;
    
    if !cache_path.exists() {
        return None;
    }

    // Read cache file
    let data = fs::read(&cache_path).ok()?;
    
    // Deserialize
    let index: SearchIndex = bincode::deserialize(&data).ok()?;
    
    // Validate that workspace matches
    if index.workspace_root != workspace {
        return None;
    }

    Some(index)
}

/// Save search index to disk cache
pub fn save_cache(workspace: &Path, index: &SearchIndex) -> io::Result<()> {
    let cache_path = get_cache_path(workspace)?;
    
    // Serialize index
    let data = bincode::serialize(index)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    
    // Write to file
    fs::write(&cache_path, data)?;
    
    Ok(())
}

/// Clear cache for a specific workspace
pub fn clear_cache(workspace: &Path) -> io::Result<()> {
    let cache_path = get_cache_path(workspace)?;
    
    if cache_path.exists() {
        fs::remove_file(&cache_path)?;
    }
    
    Ok(())
}

/// Clear all search caches
pub fn clear_all_caches() -> io::Result<()> {
    let cache_dir = get_cache_dir()?;
    
    if cache_dir.exists() {
        fs::remove_dir_all(&cache_dir)?;
    }
    
    Ok(())
}
