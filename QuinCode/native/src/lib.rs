#![deny(clippy::all)]
// Some helpers are only reachable through the napi layer, which test builds compile out.
#![cfg_attr(test, allow(dead_code))]

// napi bindings are compiled out of `cargo test` builds (the test binary cannot link the
// Node-API symbols); all logic they call lives in napi-free modules under `search`.
#[cfg(not(test))]
mod file_system;
#[cfg(not(test))]
mod system_stats;
mod search;

#[cfg(not(test))]
pub use file_system::*;
#[cfg(not(test))]
pub use search::api::*;
#[cfg(not(test))]
pub use system_stats::*;
