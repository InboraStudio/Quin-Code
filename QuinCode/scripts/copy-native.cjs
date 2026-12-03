#!/usr/bin/env node
/**
 * Copies the cargo-built native library to `quincode_native.node` so Node/Electron can
 * `require()` it.
 *
 *   node scripts/copy-native.cjs            # release (default)
 *   node scripts/copy-native.cjs debug
 *
 * Source (per platform), in native/target/<profile>/:
 *   win32  -> quincode_native.dll
 *   darwin -> libquincode_native.dylib
 *   linux  -> libquincode_native.so
 */
'use strict';

const fs = require('fs');
const path = require('path');

const profile = (process.argv[2] || 'release').toLowerCase();
if (profile !== 'release' && profile !== 'debug') {
  console.error(`[copy-native] Unknown profile "${process.argv[2]}". Use "release" or "debug".`);
  process.exit(2);
}

const libNames = {
  win32: 'quincode_native.dll',
  darwin: 'libquincode_native.dylib',
  linux: 'libquincode_native.so',
  freebsd: 'libquincode_native.so',
};
const libName = libNames[process.platform];
if (!libName) {
  console.error(`[copy-native] Unsupported platform: ${process.platform}`);
  process.exit(1);
}

const targetDir = path.resolve(__dirname, '..', 'native', 'target', profile);
const src = path.join(targetDir, libName);
const dest = path.join(targetDir, 'quincode_native.node');

if (!fs.existsSync(src)) {
  console.error(
    `[copy-native] Native library not found: ${src}\n` +
      `[copy-native] Build it first: cargo build --manifest-path=native/Cargo.toml${profile === 'release' ? ' --release' : ''}`,
  );
  process.exit(1);
}

try {
  fs.copyFileSync(src, dest);
} catch (err) {
  // On Windows the destination may be locked by a running Electron instance.
  console.error(`[copy-native] Failed to copy ${src} -> ${dest}: ${err.message}`);
  process.exit(1);
}
console.log(`[copy-native] ${path.relative(process.cwd(), src)} -> ${path.relative(process.cwd(), dest)}`);
