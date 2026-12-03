//! Workspace search: indexing, symbol extraction, fuzzy file/symbol search and full-text search.
//!
//! Everything except `api` is plain Rust without napi types, so it can be unit-tested with
//! `cargo test`. `api` holds the napi bindings and is compiled out of test builds.
pub mod cache;
pub mod content;
pub mod engine;
pub mod indexer;
pub mod query;
pub mod ranker;
pub mod symbol_extractor;

#[cfg(not(test))]
pub mod api;
