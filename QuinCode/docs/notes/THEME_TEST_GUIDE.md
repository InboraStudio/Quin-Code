# Test file for theme verification

## Instructions
1. **Open DevTools** (F12)
2. **Check Console** - You should see: "✅ QuinCode custom themes registered!"
3. **Test different languages:**

### JavaScript Test
```javascript
// This is a comment
const myVar = "Hello World";
let number = 123;
function myFunction() {
    if (true) {
        return number + 5;
    }
}
```

### Python Test
```python
# This is a comment
def my_function():
    my_var = "Hello World"
    number = 123
    if True:
        return number + 5
```

### CSS Test
```css
/* This is a comment */
.my-class {
    color: #ff0000;
    font-size: 16px;
}
```

## Expected Colors
- **Comments**: Pink italic (`// This is a comment`)
- **Keywords**: Blue italic (`if`, `function`, `def`, `return`)
- **Strings**: Rose (`"Hello World"`)
- **Numbers**: Pale yellow italic (`123`)
- **Variables/Identifiers**: Light pink (`myVar`)

## If Theme Still Not Working

Try this in DevTools Console:
```javascript
// Check current theme
monaco.editor.getModels()[0].getModeId()

// List all registered themes (should include 'quincode-dark')
Object.keys(monaco.editor._themeService._builtInThemes || monaco.editor._themes || {})
```

## Hard Refresh
- **Windows**: Ctrl + Shift + R or Ctrl + F5
- **Mac**: Cmd + Shift + R

This clears the browser cache and forces a fresh load!
