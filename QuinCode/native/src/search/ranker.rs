use crate::search::engine::SearchResult;
use crate::search::query::Query;
use std::path::Path;

/// Rank search results by relevance
pub fn rank_results(results: &mut [SearchResult], query: &Query) {
    results.sort_by(|a, b| {
        // Primary: Score (higher is better)
        let score_cmp = b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal);
        if score_cmp != std::cmp::Ordering::Equal {
            return score_cmp;
        }

        // Secondary: Exact matches first
        let a_exact = a.name.to_lowercase() == query.pattern.to_lowercase();
        let b_exact = b.name.to_lowercase() == query.pattern.to_lowercase();
        match (a_exact, b_exact) {
            (true, false) => return std::cmp::Ordering::Less,
            (false, true) => return std::cmp::Ordering::Greater,
            _ => {}
        }

        // Tertiary: Prefix matches
        let a_prefix = a.name.to_lowercase().starts_with(&query.pattern.to_lowercase());
        let b_prefix = b.name.to_lowercase().starts_with(&query.pattern.to_lowercase());
        match (a_prefix, b_prefix) {
            (true, false) => return std::cmp::Ordering::Less,
            (false, true) => return std::cmp::Ordering::Greater,
            _ => {}
        }

        // Quaternary: Path depth (shallower is better)
        let a_depth = Path::new(&a.path).components().count();
        let b_depth = Path::new(&b.path).components().count();
        let depth_cmp = a_depth.cmp(&b_depth);
        if depth_cmp != std::cmp::Ordering::Equal {
            return depth_cmp;
        }

        // Final: Alphabetical
        a.name.cmp(&b.name)
    });
}

/// Calculate match quality score
pub fn calculate_score(text: &str, pattern: &str, case_sensitive: bool) -> f64 {
    let search_text = if case_sensitive {
        text.to_string()
    } else {
        text.to_lowercase()
    };
    
    let search_pattern = if case_sensitive {
        pattern.to_string()
    } else {
        pattern.to_lowercase()
    };

    // Exact match: highest score
    if search_text == search_pattern {
        return 1000.0;
    }

    // Prefix match: high score
    if search_text.starts_with(&search_pattern) {
        return 500.0 + (pattern.len() as f64 / text.len() as f64) * 100.0;
    }

    // Contains match: medium score
    if let Some(pos) = search_text.find(&search_pattern) {
        let position_penalty = pos as f64;
        return 200.0 - position_penalty;
    }

    // Default fuzzy score
    50.0
}
