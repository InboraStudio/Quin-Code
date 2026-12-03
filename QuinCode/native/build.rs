fn main() {
    // napi-sys resolves Node-API symbols from the host process at runtime on Windows,
    // so the windows-gnu (MinGW cross-compile) target needs no libnode.dll import library.
    // napi-build insists on one for that target, so skip it there.
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if os == "windows" && env == "gnu" {
        return;
    }
    napi_build::setup();
}
