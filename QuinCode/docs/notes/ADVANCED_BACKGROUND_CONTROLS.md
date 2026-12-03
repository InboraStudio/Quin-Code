# 🎨 Advanced Background Controls - QuinCode

## ✨ New Features Added!

Your anime girl backgrounds now have **ADVANCED CONTROLS**:

---

## 🆕 What's New:

### 1. **🔄 Rotation Control**
- Rotate your character from **-180° to +180°**
- Smooth slider control
- Perfect for tilting heads or dynamic poses!

**How to Use:**
1. Open Settings (Ctrl+,)
2. Go to "Appearance"
3. Adjust "Background Rotation" slider
4. Watch your character rotate in real-time! 🌀

**Pro Tip:** 
- `-15°` = Slight tilt left (cute!)
- `+15°` = Slight tilt right
- `90°` or `-90°` = Full sideways rotation

---

### 2. **🪞 Flip Horizontally**
- Mirror your character with one click!
- Great for changing the direction they're facing
- Combine with rotation for unique poses

**How to Use:**
1. Settings → Appearance
2. Toggle "Flip Horizontally"
3. Character instantly mirrors! ✨

---

### 3. **📍 Custom X/Y Positioning**
- **NO MORE FIXED POSITIONS!**
- Place your character **ANYWHERE** on the screen
- Precision control with percentage-based sliders

**How to Use:**
1. Settings → Appearance → "Background Position"
2. Select **"Custom (X/Y)"** from dropdown
3. Adjust "X Position (%)" slider (0-100%)
   - 0% = Far left
   - 50% = Center
   - 100% = Far right
4. Adjust "Y Position (%)" slider (0-100%)
   - 0% = Top
   - 50% = Middle
   - 100% = Bottom

---

### 4. **🖱️ DRAG AND DROP!**
- **BIGGEST FEATURE:** Drag your anime girl anywhere!
- Works **ONLY** in Custom position mode
- Auto-saves position when you release

**How to Use:**
1. Set Position to "Custom (X/Y)"
2. Click and hold on the character
3. Drag to desired location
4. Release mouse - position saved automatically!

**Visual Feedback:**
- Cursor changes to "move" icon (↔️)
- Smooth drag animation
- Position persists after closing app!

---

## 📋 Complete Settings List:

Now in **Settings → Appearance**, you have:

1. ✅ **Enable Background Image** (toggle)
2. 🎭 **Background Character** (6 options dropdown)
3. 👁️ **Background Opacity** (0-100% slider)
4. 📏 **Background Size** (10-100% slider)
5. 📍 **Background Position** (7 options dropdown)
   - Bottom Right
   - Bottom Left
   - Top Right
   - Top Left
   - Center
   - Bottom Center
   - **Custom (X/Y)** ← NEW!
6. 🔄 **Background Rotation** (-180° to +180° slider) ← NEW!
7. 🪞 **Flip Horizontally** (toggle) ← NEW!
8. ⬅️ **X Position (%)** (0-100% slider) ← NEW!
9. ⬆️ **Y Position (%)** (0-100% slider) ← NEW!

---

## 🎮 Advanced Usage Examples:

### **Example 1: Tilted Character in Corner**
```
Position: Bottom Right
Rotation: -12°
Flip: Off
Opacity: 35%
Size: 45%
```
Result: Cute tilted pose in corner!

### **Example 2: Mirrored and Centered**
```
Position: Custom (X/Y)
X: 50%, Y: 60%
Rotation: 0°
Flip: ON
Opacity: 40%
Size: 50%
```
Result: Centered, facing opposite direction!

### **Example 3: Sideways on Left**
```
Position: Custom (X/Y)
X: 10%, Y: 50%
Rotation: -90°
Flip: Off
Opacity: 25%
Size: 60%
```
Result: Character lying sideways on left edge!

### **Example 4: Dramatic Diagonal**
```
Position: Custom (X/Y)
X: 85%, Y: 75%
Rotation: 25°
Flip: ON
Opacity: 50%
Size: 55%
```
Result: Dynamic diagonal pose!

---

## 🔧 Technical Details:

**Drag and Drop Implementation:**
- Uses mouse events (mousedown, mousemove, mouseup)
- Calculates percentage-based positioning
- Saves to settings automatically on release
- Bounded to editor area (0-100%)

**Transform System:**
```css
transform: rotate(degrees) scaleX(flip) translate(custom);
```

**Performance:**
- Hardware-accelerated CSS transforms
- Smooth 60 FPS animations
- No lag or stuttering
- Instant position updates

---

## 💡 Pro Tips:

### **Readable Code with Visible Character:**
- Opacity: 25-35%
- Size: 35-45%
- Position: Bottom Right or Custom in corner
- Rotation: -5° to +5° (subtle tilt)

### **Maximum Aesthetic:**
- Opacity: 50-60%
- Size: 55-65%
- Position: Custom (centered slightly off)
- Rotation: 10-20°
- Flip: Try both!

### **Code Focus Mode:**
- Opacity: 15-20%
- Size: 30%
- Position: Bottom Right
- Rotation: 0°

---

## 🎯 Keyboard Shortcuts:

| Action | Shortcut |
|--------|----------|
| Open Settings | `Ctrl + ,` |
| Close Settings | `Esc` |
| Save Settings | Automatic on change! |

---

## 🐛 Troubleshooting:

**Dragging not working?**
- Make sure Position is set to "Custom (X/Y)"
- Check that background is enabled
- Cursor should show move icon (↔️)

**Character rotated weird?**
- Reset rotation to 0°
- Try flipping horizontal
- Adjust transform origin

**Custom position not saving?**
- Wait a moment after dragging
- Check console for errors (F12)
- Try manual sliders instead

**Character clipped/cut off?**
- Adjust X/Y to move away from edges
- Reduce size percentage
- Check container bounds

---

## 🎨 Creative Ideas:

1. **Coding Companion:** Bottom right, subtle tilt, 30% opacity
2. **Screen Guardian:** Top center, rotated slightly, watching over code
3. **Shy Peek:** Far corner, heavily rotated, peeking in
4. **Center Stage:** Middle of screen, high opacity (for breaks!)
5. **Dynamic Pose:** Custom position with rotation, constantly changing

---

## 📊 Settings File Structure:

```json
{
  "editor": {
    "backgroundImage": {
      "enabled": true,
      "imageId": "beauty-hunt",
      "position": "custom",
      "opacity": 35,
      "size": 45,
      "rotation": -12,
      "flipHorizontal": false,
      "customX": 85,
      "customY": 80
    }
  }
}
```

---

## 🚀 Coming Soon (Maybe!):

- [ ] Vertical flip option
- [ ] Multiple characters at once
- [ ] Animation presets (bobbing, waving)
- [ ] Character reactions to events
- [ ] Seasonal outfits/variations
- [ ] Character speech bubbles

---

## 🎉 Summary:

You now have **COMPLETE CONTROL** over your anime girl backgrounds:

✅ **6 characters** to choose from  
✅ **Drag anywhere** on screen  
✅ **Rotate** -180° to +180°  
✅ **Flip** horizontally  
✅ **Custom positioning** with X/Y sliders  
✅ **All settings** auto-save  
✅ **Works perfectly** with existing features  

**Enjoy your fully customizable coding companion!** 💖✨

---

*For more info, check the main README files in:*
- `UwU Hehe/README.md`
- `editor-backgrounds/README.txt`
