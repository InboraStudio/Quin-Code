//! Fuzzy scoring for file and symbol results. Pure Rust, no napi types.

use fuzzy_matcher::skim::SkimMatcherV2;
use fuzzy_matcher::FuzzyMatcher;

pub fn make_matcher(case_sensitive: bool) -> SkimMatcherV2 {
    let m = SkimMatcherV2::default();
    if case_sensitive {
        m.respect_case()
    } else {
        m.ignore_case()
    }
}

fn eq_ci(a: &str, b: &str, cs: bool) -> bool {
    if cs {
        a == b
    } else {
        a.eq_ignore_ascii_case(b) || a.to_lowercase() == b.to_lowercase()
    }
}

fn starts_ci(a: &str, prefix: &str, cs: bool) -> bool {
    if cs {
        a.starts_with(prefix)
    } else {
        a.to_lowercase().starts_with(&prefix.to_lowercase())
    }
}

/// Score a file by fuzzy-matching `pattern` against its relative path, with a strong boost
/// when the file NAME matches. Whitespace-separated tokens must all match the path.
pub fn score_file(m: &SkimMatcherV2, rel: &str, pattern: &str, cs: bool) -> Option<f64> {
    let file_name = rel.rsplit('/').next().unwrap_or(rel);
    let depth = rel.matches('/').count() as f64;
    let tokens: Vec<&str> = pattern.split_whitespace().collect();
    if tokens.len() > 1 {
        let mut total = 0i64;
        for t in &tokens {
            total += m.fuzzy_match(rel, t)?;
        }
        return Some(total as f64 - depth);
    }
    let stem = file_name.split('.').next().unwrap_or(file_name);
    if let Some(name_score) = m.fuzzy_match(file_name, pattern) {
        let mut score = name_score as f64 * 2.0;
        if eq_ci(file_name, pattern, cs) || eq_ci(stem, pattern, cs) {
            score += 1000.0;
        } else if starts_ci(file_name, pattern, cs) {
            score += 300.0;
        }
        return Some(score - depth);
    }
    m.fuzzy_match(rel, pattern).map(|s| s as f64 - depth)
}

/// Score a symbol name.
pub fn score_symbol(m: &SkimMatcherV2, name: &str, pattern: &str, cs: bool) -> Option<f64> {
    let base = m.fuzzy_match(name, pattern)? as f64 * 2.0;
    let bonus = if eq_ci(name, pattern, cs) {
        1000.0
    } else if starts_ci(name, pattern, cs) {
        300.0
    } else {
        0.0
    };
    Some(base + bonus)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filename_boost() {
        let m = make_matcher(false);
        let exact = score_file(&m, "src/components/Editor.tsx", "editor", false).unwrap();
        let in_dir = score_file(&m, "src/editor/utils.ts", "editor", false).unwrap();
        assert!(exact > in_dir, "{exact} <= {in_dir}");
        assert!(score_file(&m, "src/a.ts", "zzz", false).is_none());
        assert!(score_file(&m, "src/editor/utils.ts", "editor utils", false).is_some());
        let s1 = score_symbol(&m, "EditorManager", "EditorManager", false).unwrap();
        let s2 = score_symbol(&m, "createEditorManagerFactory", "EditorManager", false).unwrap();
        assert!(s1 > s2);
    }
}
