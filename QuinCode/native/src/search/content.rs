//! Content (full-text) matching. Pure Rust, no napi types.
//!
//! Offsets semantics (also documented in index.d.ts):
//! * `line`   — 1-based line number.
//! * `column` — 1-based column of the match start in the ORIGINAL line, in UTF-16 code units
//!   (same unit as Monaco/VS Code columns and JS string indices).
//! * `match_start` / `match_end` — UTF-16 code-unit offsets into `preview` (JS
//!   `preview.slice(matchStart, matchEnd)` yields the matched text, possibly clipped).

use crate::search::query::QueryFlags;
use crate::search::symbol_extractor::{utf16_len, LineIndex};
use regex::{Regex, RegexBuilder};

pub const MAX_PREVIEW_CHARS: usize = 240;
/// Context kept before the match when a long line has to be windowed.
const PREVIEW_CONTEXT_BEFORE: usize = 40;
const ELLIPSIS: char = '\u{2026}';

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LineHit {
    pub line: u32,
    pub column: u32,
    pub preview: String,
    pub match_start: u32,
    pub match_end: u32,
}

pub struct ContentMatcher {
    re: Regex,
    whole_word: bool,
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

impl ContentMatcher {
    pub fn new(pattern: &str, flags: &QueryFlags) -> Result<Self, String> {
        let source = if flags.regex { pattern.to_string() } else { regex::escape(pattern) };
        let re = RegexBuilder::new(&source)
            .case_insensitive(!flags.case_sensitive)
            .multi_line(true)
            .crlf(true)
            .size_limit(64 * 1024 * 1024)
            .build()
            .map_err(|e| format!("Invalid regular expression: {e}"))?;
        Ok(Self { re, whole_word: flags.whole_word })
    }

    /// Like VS Code / `\b`: an edge of the match that is a word character must not be
    /// adjacent to another word character.
    fn word_bounded(&self, text: &str, start: usize, end: usize) -> bool {
        let m = &text[start..end];
        let first = m.chars().next();
        let last = m.chars().next_back();
        if let Some(f) = first {
            if is_word_char(f) && text[..start].chars().next_back().is_some_and(is_word_char) {
                return false;
            }
        }
        if let Some(l) = last {
            if is_word_char(l) && text[end..].chars().next().is_some_and(is_word_char) {
                return false;
            }
        }
        true
    }

    /// Every matching line (one hit per line, first match on that line), up to `max_hits`.
    pub fn find_lines(&self, text: &str, max_hits: usize) -> Vec<LineHit> {
        let mut hits = Vec::new();
        if max_hits == 0 || !self.re.is_match(text) {
            return hits;
        }
        let lines = LineIndex::new(text);
        let mut pos = 0usize;
        while pos <= text.len() && hits.len() < max_hits {
            let Some(m) = self.re.find_at(text, pos) else { break };
            if m.start() == m.end() || (self.whole_word && !self.word_bounded(text, m.start(), m.end())) {
                // advance one char past the match start and retry
                pos = next_boundary(text, m.start());
                continue;
            }
            let line = lines.line_of(m.start());
            let (ls, le) = lines.line_range(line);
            let m_end = m.end().min(le).max(m.start());
            let column = utf16_len(&text[ls..m.start()]) as u32 + 1;
            let (preview, ps, pe) = make_preview(&text[ls..le], m.start() - ls, m_end - ls);
            hits.push(LineHit { line: line as u32 + 1, column, preview, match_start: ps, match_end: pe });
            if line + 1 >= lines.line_count() {
                break;
            }
            pos = lines.line_start(line + 1);
        }
        hits
    }
}

fn next_boundary(text: &str, i: usize) -> usize {
    let mut j = i + 1;
    while j < text.len() && !text.is_char_boundary(j) {
        j += 1;
    }
    j
}

/// Build a trimmed preview of `line` (max `MAX_PREVIEW_CHARS` chars) that keeps the match
/// `[ms, me)` (byte offsets into `line`) visible. Returns (preview, start, end) with UTF-16
/// offsets into the preview.
pub fn make_preview(line: &str, ms: usize, me: usize) -> (String, u32, u32) {
    // trim, but never cut into the match
    let lead = line.len() - line.trim_start().len();
    let ts = lead.min(ms);
    let trail_end = line.trim_end().len();
    let te = trail_end.max(me);
    let body = &line[ts..te];
    let (ms, me) = (ms - ts, me - ts);

    let total_chars = body.chars().count();
    if total_chars <= MAX_PREVIEW_CHARS {
        let s = utf16_len(&body[..ms]) as u32;
        let e = s + utf16_len(&body[ms..me]) as u32;
        return (body.to_string(), s, e);
    }

    // window around the match, in chars
    let mcs = body[..ms].chars().count();
    let mce = mcs + body[ms..me].chars().count();
    let budget = MAX_PREVIEW_CHARS - 2; // room for ellipses
    let start_c = if mce <= budget { 0 } else { mcs.saturating_sub(PREVIEW_CONTEXT_BEFORE) };
    let end_c = (start_c + budget).min(total_chars);

    let byte_at = |c: usize| body.char_indices().nth(c).map(|(b, _)| b).unwrap_or(body.len());
    let (wb, we) = (byte_at(start_c), byte_at(end_c));
    let mut out = String::with_capacity(we - wb + 8);
    if start_c > 0 {
        out.push(ELLIPSIS);
    }
    let prefix_units = utf16_len(&out) as u32;
    out.push_str(&body[wb..we]);
    if end_c < total_chars {
        out.push(ELLIPSIS);
    }
    let cms = ms.clamp(wb, we);
    let cme = me.clamp(wb, we);
    let s = prefix_units + utf16_len(&body[wb..cms]) as u32;
    let e = s + utf16_len(&body[cms..cme]) as u32;
    (out, s, e)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flags(cs: bool, ww: bool, re: bool) -> QueryFlags {
        QueryFlags { case_sensitive: cs, whole_word: ww, regex: re }
    }

    fn slice16(s: &str, a: u32, b: u32) -> String {
        let u: Vec<u16> = s.encode_utf16().collect();
        String::from_utf16(&u[a as usize..b as usize]).unwrap()
    }

    #[test]
    fn multiple_hits_with_positions() {
        let text = "foo\n  call(foo)\nbar\r\n\tFOO and foo\n";
        let m = ContentMatcher::new("foo", &flags(false, false, false)).unwrap();
        let hits = m.find_lines(text, 50);
        assert_eq!(hits.len(), 3);
        assert_eq!((hits[0].line, hits[0].column), (1, 1));
        assert_eq!((hits[1].line, hits[1].column), (2, 8));
        assert_eq!(hits[1].preview, "call(foo)");
        assert_eq!(slice16(&hits[1].preview, hits[1].match_start, hits[1].match_end), "foo");
        assert_eq!((hits[2].line, hits[2].column), (4, 2));
        assert_eq!(slice16(&hits[2].preview, hits[2].match_start, hits[2].match_end), "FOO");

        let cs = ContentMatcher::new("FOO", &flags(true, false, false)).unwrap();
        assert_eq!(cs.find_lines(text, 50).len(), 1);
        // per-file cap
        assert_eq!(m.find_lines(text, 2).len(), 2);
    }

    #[test]
    fn whole_word() {
        let text = "distance\nlet dist = 1;\nredistribute dist_x\n";
        let m = ContentMatcher::new("dist", &flags(false, true, false)).unwrap();
        let hits = m.find_lines(text, 50);
        assert_eq!(hits.iter().map(|h| h.line).collect::<Vec<_>>(), vec![2]);
        assert_eq!(hits[0].column, 5);
        let plain = ContentMatcher::new("dist", &flags(false, false, false)).unwrap();
        assert_eq!(plain.find_lines(text, 50).len(), 3);
        // whole word retries later on the same line
        let m2 = ContentMatcher::new("ab", &flags(false, true, false)).unwrap();
        let h2 = m2.find_lines("abc ab\n", 50);
        assert_eq!((h2.len(), h2[0].column), (1, 5));
    }

    #[test]
    fn regex_and_literal_escaping() {
        let text = "ipcMain.handle('a', x)\nipcMainXhandle\nipcMain.on('b')\n";
        let lit = ContentMatcher::new("ipcMain.handle", &flags(true, false, false)).unwrap();
        assert_eq!(lit.find_lines(text, 50).len(), 1);
        let re = ContentMatcher::new(r"ipcMain\.(handle|on)\('(\w)'", &flags(true, false, true)).unwrap();
        let hits = re.find_lines(text, 50);
        assert_eq!(hits.iter().map(|h| h.line).collect::<Vec<_>>(), vec![1, 3]);
        let anchored = ContentMatcher::new(r"^ipcMain\.on", &flags(true, false, true)).unwrap();
        assert_eq!(anchored.find_lines(text, 50)[0].line, 3);
        assert!(ContentMatcher::new("(", &flags(true, false, true)).is_err());
        // empty-matching regex must not loop forever or report empty hits
        let empty = ContentMatcher::new("x*", &flags(true, false, true)).unwrap();
        assert_eq!(empty.find_lines("ab\nxx\n", 50).iter().map(|h| h.line).collect::<Vec<_>>(), vec![2]);
    }

    #[test]
    fn utf16_columns_and_long_lines() {
        let text = "  é𝄞 needle";
        let m = ContentMatcher::new("needle", &flags(false, false, false)).unwrap();
        let h = &m.find_lines(text, 5)[0];
        assert_eq!(h.column, 7); // 2 spaces + é(1) + 𝄞(2) + space(1) + 1
        assert_eq!(slice16(&h.preview, h.match_start, h.match_end), "needle");

        let long = format!("{}needle{}", "a".repeat(1000), "b".repeat(1000));
        let h = &m.find_lines(&long, 5)[0];
        assert!(h.preview.chars().count() <= MAX_PREVIEW_CHARS);
        assert_eq!(slice16(&h.preview, h.match_start, h.match_end), "needle");
        assert_eq!(h.column, 1001);
    }
}
