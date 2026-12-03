# Background Image & Theme Fix

## Problem
When a file was opened in the editor:
- ❌ Background image disappeared
- ❌ Syntax highlighting colors were not visible

## Root Cause
Monaco Editor's background was set to solid `#111111 !important`, which:
1. Blocked the background image from showing through
2. Overrode the custom theme colors

## Solution Applied

### 1. Made Monaco Background Transparent
**File:** `src/styles/main.css` (lines 1112-1126)

Changed from:
```css
background-color: #111111 !important;
```

To:
```css
background-color: transparent !important;
```

This allows the background image to show through while Monaco's text and other elements remain visible on top.

### 2. Fixed Z-Index Layering
**File:** `src/styles/main.css` (lines 1133-1149)

Updated z-index stack:
- Editor container background: `#111111` (or `#ffffff` for light theme)
- Background image layer: `z-index: 1`
- Monaco editor: `z-index: 2`

This ensures proper layering: Container → Background Image → Editor Content

### 3. Custom Theme Colors
**File:** `src/components/editor.ts` (lines 80-210)

Defined custom themes directly in code:
- `quincode-dark` - Custom dark theme with pink comments, blue keywords, etc.
- `quincode-light` - Basic light theme

## Result ✅

Now when you open a file:
- ✅ Background image stays visible
- ✅ Syntax highlighting colors work perfectly
- ✅ Custom theme colors are applied
- ✅ Everything is defined in your code (no external JSON files needed)

## How It Works

The editor now uses a layered approach:

```
┌─────────────────────────────────┐
│  Monaco Editor (z-index: 2)     │  ← Code text with syntax colors
│  ▽ transparent background ▽     │
├─────────────────────────────────┤
│  Background Image (z-index: 1)  │  ← Your anime character image
├─────────────────────────────────┤
│  Container (#282C34)            │  ← Fallback dark background
└─────────────────────────────────┘
```

The transparent Monaco background allows you to see through to the background image while still showing all the colored code syntax on top!
