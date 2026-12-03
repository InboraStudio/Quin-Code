# Custom Theme Guide - QuinCode IDE

Your Monaco Editor now has custom themes **defined directly in code**! No need for external JSON files.

## ✅ What I Did

1. **Added a `defineCustomThemes()` method** in `editor.ts` that defines themes directly in TypeScript code
2. **Created two themes:**
   - `quincode-dark` - A custom dark theme based on your Alex's Dark Theme colors
   - `quincode-light` - A basic light theme
3. **Updated the editor** to use these custom themes automatically

## 🎨 How to Customize Your Theme Colors

Open `src/components/editor.ts` and find the `defineCustomThemes()` method (around line 80). Here's what you can customize:

### Syntax Highlighting (Token Colors)

```typescript
rules: [
    // Comments - pink italic
    { token: 'comment', foreground: 'd198b9', fontStyle: 'italic' },
    
    // Keywords (if, else, return) - blue italic
    { token: 'keyword', foreground: '8aa9e2', fontStyle: 'italic' },
    
    // Strings - rose color
    { token: 'string', foreground: 'BE7689' },
    
    // Numbers - pale yellow italic
    { token: 'number', foreground: 'f7fce9', fontStyle: 'italic' },
    
    // Function names - light green
    { token: 'entity.name.function', foreground: 'DAFBAC' },
    
    // Class names - cream
    { token: 'entity.name.class', foreground: 'FAE3C6' },
    
    // Variables - light pink
    { token: 'variable', foreground: 'ffd2e9' },
]
```

### Editor UI Colors

```typescript
colors: {
    'editor.background': '#0055ffff',           // Editor background
    'editor.foreground': '#D7DAE0',           // Default text color
    'editor.lineHighlightBackground': '#ffc2de1f', // Current line highlight
    'editor.selectionBackground': '#505663',  // Selected text background
    'editorCursor.foreground': '#8BB5B0',     // Cursor color
    'editorLineNumber.foreground': '#636D83', // Line numbers
}
```

## 🔧 Common Token Types

Here are the most common token types you can customize:

| Token | What it colors |
|-------|---------------|
| `comment` | Comments in code |
| `keyword` | Keywords like `if`, `else`, `return`, `const` |
| `string` | String literals |
| `number` | Numbers |
| `variable` | Variable names |
| `variable.parameter` | Function parameters |
| `entity.name.function` | Function names |
| `entity.name.class` | Class names |
| `entity.name.tag` | HTML/JSX tags |
| `entity.other.attribute-name` | HTML/JSX attributes |
| `constant` | Constants |
| `storage` | Storage keywords like `var`, `let`, `function` |
| `support.function` | Built-in functions |
| `support.type` | Built-in types |

## 💡 Quick Tips

1. **Colors**: Use 6-digit hex without `#`: `'FF69B4'` not `'#FF69B4'`
2. **Font styles**: Can be `'italic'`, `'bold'`, `'underline'`, or combine with spaces
3. **Test your changes**: Just reload your dev server and the theme updates automatically!

## 🎯 Example: Make Comments Green

Find this line in `defineCustomThemes()`:
```typescript
{ token: 'comment', foreground: 'd198b9', fontStyle: 'italic' },
```

Change to:
```typescript
{ token: 'comment', foreground: '00FF00', fontStyle: 'italic' },
```

Save the file and reload - your comments are now bright green!

## 🌈 Creating a Completely New Theme

To add a third theme:

1. In `defineCustomThemes()`, add another `monaco.editor.defineTheme()` call:

```typescript
monaco.editor.defineTheme('my-awesome-theme', {
    base: 'vs-dark',  // or 'vs' for light
    inherit: true,
    rules: [
        // Your token colors here
    ],
    colors: {
        // Your UI colors here
    }
});
```

2. Update the theme selection in `init()` method:

```typescript
theme: 'my-awesome-theme'  // Use your theme name
```

## 📚 Resources

- [Monaco Editor Theme Customization](https://microsoft.github.io/monaco-editor/playground.html#customizing-the-appearence-exposed-colors)
- [TextMate Scopes Reference](https://macromates.com/manual/en/language_grammars)

Your theme is now part of your code - no external files needed! 🚀
