# Split Window Feature - Usage Guide

## Overview

QuinCode now has a fully functional split window system that allows you to view and edit multiple files side-by-side in a dynamic and scalable way!

## Features

✅ **One-Click Split Controls** - Each editor panel has toolbar buttons for easy splitting
✅ **Resizable Panels** - Drag the split divider to resize panels
✅ **Horizontal & Vertical Splits** - Split right or down to organize your workspace
✅ **Keyboard Shortcuts** - Quick access with keyboard commands
✅ **Active Panel Highlighting** - Blue border shows which panel is active
✅ **Close Individual Splits** - Remove splits you don't need anymore

## How to Use

### Using Toolbar Buttons (One-Click!)

Each editor panel has a small toolbar at the top (appears on hover) with three buttons:

1. **Split Right** (⬌ icon) - Creates a vertical split, showing a new editor to the right
2. **Split Down** (⬍ icon) - Creates a horizontal split, showing a new editor below
3. **Close Split** (✕ icon) - Closes the current split panel

### Keyboard Shortcuts

- **Alt + \\** - Split current panel to the right
- **Alt + Shift + \\** - Split current panel down
- **Ctrl + Shift + W** - Close current split panel (only works if you have multiple panels)

### Resizing Panels

1. Hover over the divider between two panels
2. The divider will highlight in blue
3. Click and drag to resize
4. Release to set the new size

### Switching Between Panels

Simply click on any editor panel to make it active. The active panel will have a blue border.

## Tips & Best Practices

1. **Start Simple** - Begin with 2 panels and add more as needed
2. **Use for Comparison** - Great for comparing two files side-by-side
3. **Multi-file Editing** - Work on related files simultaneously
4. **Responsive Sizing** - Resize panels to give more space to your primary file
5. **Close When Done** - Remove splits you no longer need to reduce clutter

## Technical Details

### Architecture

- **SplitViewManager** - Manages the entire split view system
- **Split Panels** - Each panel contains an EditorGroup
- **EditorGroup** - Manages tabs and editors within a panel
- **Resizers** - Custom drag handles between panels

### File Structure

```
src/
├── components/
│   ├── split-view-manager.ts  (New - Core split logic)
│   ├── tabs.ts                 (Updated - Uses SplitViewManager)
│   └── editor-group.ts         (Existing - Manages tabs)
└── styles/
    └── split-view.css          (New - Split view styling)
```

## Troubleshooting

### Split toolbar not visible
- Hover over the top of the editor panel
- The toolbar fades in on hover and when the panel is active

### Can't resize panels
- Make sure you're dragging the divider between panels, not the border
- The divider is 4px wide and turns blue on hover

### Close button doesn't work
- You must have at least 2 panels open to close one
- The last remaining panel cannot be closed

### Keyboard shortcuts not working
- Make sure focus is on the editor
- The shortcuts won't work if a modal or input field has focus

## Future Enhancements

Possible improvements for future versions:
- Save split layouts
- Drag tabs between panels
- Split presets (2-column, 3-column, etc.)
- Nested splits (splits within splits)

## Enjoy Your Enhanced Workflow!

The split window feature makes QuinCode a powerful tool for multi-file development. Experiment with different layouts to find what works best for your coding style!
