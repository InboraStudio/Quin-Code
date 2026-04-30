use crate::search::engine::SymbolData;
use crate::search::engine::SymbolKind;
use regex::Regex;
use std::path::Path;

/// Extract symbols from source code
pub fn extract_symbols(path: &Path, content: &str) -> Vec<SymbolData> {
    let ext = path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");

    match ext {
        "rs" => extract_rust_symbols(content),
        "ts" | "js" | "tsx" | "jsx" => extract_typescript_symbols(content),
        "py" => extract_python_symbols(content),
        "go" => extract_go_symbols(content),
        "c" | "cpp" | "cc" | "h" | "hpp" => extract_c_symbols(content),
        _ => Vec::new(),
    }
}

/// Extract Rust symbols (functions, structs, enums, traits, impls)
fn extract_rust_symbols(content: &str) -> Vec<SymbolData> {
    let mut symbols = Vec::new();

    // Regex patterns for Rust symbols
    let fn_regex = Regex::new(r"(?m)^\s*(pub\s+)?(async\s+)?fn\s+(\w+)").unwrap();
    let struct_regex = Regex::new(r"(?m)^\s*(pub\s+)?struct\s+(\w+)").unwrap();
    let enum_regex = Regex::new(r"(?m)^\s*(pub\s+)?enum\s+(\w+)").unwrap();
    let trait_regex = Regex::new(r"(?m)^\s*(pub\s+)?trait\s+(\w+)").unwrap();
    let _impl_regex = Regex::new(r"(?m)^\s*impl\s+(?:\w+\s+for\s+)?(\w+)").unwrap();

    // Extract functions
    for cap in fn_regex.captures_iter(content) {
        if let Some(name) = cap.get(3) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Function,
                line,
                column: 0,
            });
        }
    }

    // Extract structs
    for cap in struct_regex.captures_iter(content) {
        if let Some(name) = cap.get(2) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Struct,
                line,
                column: 0,
            });
        }
    }

    // Extract enums
    for cap in enum_regex.captures_iter(content) {
        if let Some(name) = cap.get(2) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Enum,
                line,
                column: 0,
            });
        }
    }

    // Extract traits
    for cap in trait_regex.captures_iter(content) {
        if let Some(name) = cap.get(2) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Trait,
                line,
                column: 0,
            });
        }
    }

    symbols
}

/// Extract TypeScript/JavaScript symbols
fn extract_typescript_symbols(content: &str) -> Vec<SymbolData> {
    let mut symbols = Vec::new();

    let fn_regex = Regex::new(r"(?m)^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)").unwrap();
    let class_regex = Regex::new(r"(?m)^\s*(?:export\s+)?class\s+(\w+)").unwrap();
    let interface_regex = Regex::new(r"(?m)^\s*(?:export\s+)?interface\s+(\w+)").unwrap();
    let const_regex = Regex::new(r"(?m)^\s*(?:export\s+)?const\s+(\w+)\s*=").unwrap();
    let _method_regex = Regex::new(r"(?m)^\s*(?:public\s+|private\s+|protected\s+)?(\w+)\s*\([^)]*\)\s*[:{]").unwrap();

    // Extract functions
    for cap in fn_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Function,
                line,
                column: 0,
            });
        }
    }

    // Extract classes
    for cap in class_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Class,
                line,
                column: 0,
            });
        }
    }

    // Extract interfaces
    for cap in interface_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Interface,
                line,
                column: 0,
            });
        }
    }

    // Extract constants
    for cap in const_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Constant,
                line,
                column: 0,
            });
        }
    }

    symbols
}

/// Extract Python symbols
fn extract_python_symbols(content: &str) -> Vec<SymbolData> {
    let mut symbols = Vec::new();

    let fn_regex = Regex::new(r"(?m)^\s*def\s+(\w+)").unwrap();
    let class_regex = Regex::new(r"(?m)^\s*class\s+(\w+)").unwrap();

    for cap in fn_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Function,
                line,
                column: 0,
            });
        }
    }

    for cap in class_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Class,
                line,
                column: 0,
            });
        }
    }

    symbols
}

/// Extract Go symbols
fn extract_go_symbols(content: &str) -> Vec<SymbolData> {
    let mut symbols = Vec::new();

    let fn_regex = Regex::new(r"(?m)^\s*func\s+(\w+)").unwrap();
    let struct_regex = Regex::new(r"(?m)^\s*type\s+(\w+)\s+struct").unwrap();
    let interface_regex = Regex::new(r"(?m)^\s*type\s+(\w+)\s+interface").unwrap();

    for cap in fn_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Function,
                line,
                column: 0,
            });
        }
    }

    for cap in struct_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Struct,
                line,
                column: 0,
            });
        }
    }

    for cap in interface_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Interface,
                line,
                column: 0,
            });
        }
    }

    symbols
}

/// Extract C/C++ symbols
fn extract_c_symbols(content: &str) -> Vec<SymbolData> {
    let mut symbols = Vec::new();

    let fn_regex = Regex::new(r"(?m)^\s*(?:\w+\s+)+(\w+)\s*\([^)]*\)\s*\{").unwrap();
    let struct_regex = Regex::new(r"(?m)^\s*(?:typedef\s+)?struct\s+(\w+)").unwrap();
    let class_regex = Regex::new(r"(?m)^\s*class\s+(\w+)").unwrap();

    for cap in fn_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Function,
                line,
                column: 0,
            });
        }
    }

    for cap in struct_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Struct,
                line,
                column: 0,
            });
        }
    }

    for cap in class_regex.captures_iter(content) {
        if let Some(name) = cap.get(1) {
            let line = content[..name.start()].lines().count() as u32;
            symbols.push(SymbolData {
                name: name.as_str().to_string(),
                kind: SymbolKind::Class,
                line,
                column: 0,
            });
        }
    }

    symbols
}
