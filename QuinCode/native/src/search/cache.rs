//! On-disk (bincode) cache of search indexes, stored under the OS cache directory
//! (`<cache_dir>/QuinCode/search-cache/index_<hash>.bin`). File contents are not persisted.

use crate::search::engine::{SearchIndex, INDEX_VERSION};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

fn cache_dir() -> io::Result<PathBuf> {
    let root = dirs::cache_dir()
        .or_else(dirs::data_local_dir)
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Cache directory not found"))?;
    let dir = root.join("QuinCode").join("search-cache");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Stable (FNV-1a) hash of the workspace path, so cache file names survive Rust upgrades.
fn path_hash(workspace: &Path) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in workspace.to_string_lossy().as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn cache_path(workspace: &Path) -> io::Result<PathBuf> {
    Ok(cache_dir()?.join(format!("index_{:016x}.bin", path_hash(workspace))))
}

/// Load a cached index; `None` if missing, corrupt, from another version or another root.
pub fn load_cache(workspace: &Path) -> Option<SearchIndex> {
    let data = fs::read(cache_path(workspace).ok()?).ok()?;
    let index: SearchIndex = bincode::deserialize(&data).ok()?;
    (index.version == INDEX_VERSION && index.root == workspace).then_some(index)
}

/// Save an index atomically (write temp file, then rename).
pub fn save_cache(workspace: &Path, index: &SearchIndex) -> io::Result<()> {
    let path = cache_path(workspace)?;
    let data = bincode::serialize(index).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    let tmp = path.with_extension(format!("tmp{}", std::process::id()));
    fs::write(&tmp, data)?;
    fs::rename(&tmp, &path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}
