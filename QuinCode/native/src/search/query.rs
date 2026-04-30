
use napi_derive::napi;

/// Search mode determines what to search for
#[napi]
#[derive(Debug, PartialEq, Eq)]
pub enum SearchMode {
    File,
    Symbol,
    Content,
    All,
}

/// Search options from JavaScript
#[napi(object)]
#[derive(Debug, Clone)]
pub struct SearchOptions {
    pub case_sensitive: Option<bool>,
    pub max_results: Option<u32>,
    pub include_hidden: Option<bool>,
    pub file_extensions: Option<Vec<String>>,
}

/// Parsed search query
#[derive(Debug, Clone)]
pub struct Query {
    pub mode: SearchMode,
    pub pattern: String,
    pub case_sensitive: bool,
    pub max_results: usize,
    pub include_hidden: bool,
    pub file_extensions: Option<Vec<String>>,
}

impl Query {
    /// Parse a search query string with options
    pub fn parse(query_str: &str, options: Option<SearchOptions>) -> Self {
        let opts = options.unwrap_or(SearchOptions {
            case_sensitive: Some(false),
            max_results: Some(500),
            include_hidden: Some(false),
            file_extensions: None,
        });

        // Determine search mode from query prefix
        let (mode, pattern) = if query_str.starts_with('@') {
            // @symbol - Symbol search
            (SearchMode::Symbol, query_str[1..].to_string())
        } else if query_str.starts_with('#') {
            // #text - Content search
            (SearchMode::Content, query_str[1..].to_string())
        } else if query_str.contains(' ') || query_str.len() > 30 {
            // Likely a content search if it has spaces or is long
            (SearchMode::Content, query_str.to_string())
        } else {
            // Default to file search for short queries
            (SearchMode::File, query_str.to_string())
        };

        Query {
            mode,
            pattern,
            case_sensitive: opts.case_sensitive.unwrap_or(false),
            max_results: opts.max_results.unwrap_or(500) as usize,
            include_hidden: opts.include_hidden.unwrap_or(false),
            file_extensions: opts.file_extensions,
        }
    }

    /// Check if a file should be included based on extension filters
    pub fn matches_extension(&self, path: &std::path::Path) -> bool {
        if let Some(ref exts) = self.file_extensions {
            if let Some(ext) = path.extension() {
                let ext_str = ext.to_string_lossy().to_lowercase();
                return exts.iter().any(|e| e.to_lowercase() == ext_str);
            }
            return false;
        }
        true
    }
}
