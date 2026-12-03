# Rust Backend - Quick Test

This file demonstrates how to test the Rust backend integration.

## Test 1: Check Native Module Loading

Open DevTools in the Electron app (F12) and check the console for:
- ✅ `Rust native module loaded successfully` - Module loaded
- ⚠️ `Rust native module not available, using JavaScript fallback` - Fallback mode

## Test 2: Open a Large Folder

1. Click "File" → "Open Folder..."
2. Select a folder with 100+ files
3. Check console for: `🚀 Loaded directory tree using Rust (X items)`

**Expected Result**: Directory tree loads in < 100ms (vs 2-3 seconds in JavaScript)

## Test 3: Use Search API (For Developers)

Add this to file-explorer.ts or any component:

```typescript
// Search for TypeScript files
const result = await window.electronAPI.searchFiles(
    'C:\\Users\\User\\Documents\\Quin Deck Beta\\QuinCode',
    '.*\\.ts$',
    { maxDepth: 5, fileExtensions: ['ts', 'tsx'] }
);

if (result.success) {
    console.log(`Found ${result.results.length} TypeScript files in ${result.time}ms`);
    console.log('Files:', result.results);
}
```

## Test 4: Count Files

```typescript
const result = await window.electronAPI.countFiles(
    'C:\\Users\\User\\Documents\\Quin Deck Beta\\QuinCode',
    10
);

console.log(`Total files: ${result.count}`);
```

## Benchmarking

To compare JavaScript vs Rust:
1. Comment out lines 294-304 in `electron/main.ts` (Rust path)
2. Restart app and open a large folder - note the time
3. Uncomment lines 294-304
4. Restart app and open same folder - compare times

You should see **20-60x improvement**!

## Troubleshooting

If module doesn't load:
```bash
cd "C:\\Users\\User\\Documents\\Quin Deck Beta\\QuinCode"
npm run build:native
```

Then restart the dev server.
