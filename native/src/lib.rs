#![deny(clippy::all)]

#[macro_use]
extern crate napi_derive;

mod file_system;

pub use file_system::*;
