# Anime Girl Background Collection 💖

This folder contains your customizable anime girl backgrounds for QuinCode!

## Available Characters:

0. **🎨 Original (Editor BG)** (`editor-bg.png`)
   - The classic QuinCode background
   - Located in `editor-backgrounds` folder

1. **💖 Beauty Hunt** (`Beauty Hunt.png`)
   - Sweet and cheerful character
   - Default selection

2. **🌸 Cover Up Ah** (`Cover Up Ah.png`)
   - Shy and adorable style

3. **🦅 Emuu Ney** (`Emuu Ney.png`)
   - Fresh and energetic

4. **⚔️ Gensin Imapct** (`Gensin Imapct.png`)
   - Gaming inspired

5. **😇 Good Pai** (`Good Pai.png`)
   - Innocent and pure

6. **👑 Mommy Eh** (`Mommy Eh.png`)
   - Mature and elegant

7. **🌹 Rose Babe** (`Rose Babe.png`)
   - Elegant and charming

8. **🙈 Shy Bi** (`Shy Bi.png`)
   - Timid and cute

9. **☁️ Soft Ceu** (`Soft Ceu.png`)
   - Gentle and dreamy atmosphere

10. **😴 Tired Qun** (`Tired Qun.png`)
    - Relatable coding mood!

11. **✨ UwU** (`UwU.png`)
    - Pure uwu energy

12. **🤍 Whi Na** (`Whi Na.png`)
    - Clean and angelic

---

## How to Use:

### 1. **Enable Background Image**
   - Open Settings (Ctrl+,)
   - Go to "Appearance" section
   - Toggle "Enable Background Image" ON

### 2. **Select Your Favorite Character**
   - In Settings → "Background Character" dropdown
   - Choose from **13 different options** (12 anime girls + original)
   - Changes apply instantly!

### 3. **Customize Appearance**
   - **Opacity**: 0-100% (Default: 30%)
     - Lower = more transparent
     - Higher = more visible
   
   - **Size**: 10-100% (Default: 40%)
     - Controls character height
     - Scales proportionally
   
   - **Position**: 6 options
     - Bottom Right (recommended)
     - Bottom Left
     - Top Right
     - Top Left
     - Center
     - Bottom Center

---

## Tips for Best Results:

✅ **Recommended Settings:**
- Opacity: 30-40% (keeps code readable)
- Size: 35-50% (doesn't obstruct too much)
- Position: Bottom Right (classic anime companion position)

✅ **Performance:**
- All images are optimized PNGs
- No impact on editor performance
- Images load instantly

✅ **Minimap Friendly:**
- Character automatically shifts when minimap is enabled
- No overlap with code minimap

---

## Adding Your Own Characters:

Want to add more anime girls? Easy!

1. Place PNG images in this folder (any name)
2. Edit `src/components/settings-panel.ts`:
   ```typescript
   // Add to the options array (line ~106):
   { label: '✨ Your Character', value: 'your-id' }
   ```

3. Edit `src/components/editor.ts`:
   ```typescript
   // Add to imageMap (line ~998):
   'your-id': './UwU Hehe/Your File.png'
   ```

4. Restart QuinCode - done!

---

## Technical Details:

- **Image Format**: PNG (supports transparency)
- **Resolution**: 1000-2500px recommended
- **Aspect Ratio**: Portrait orientation works best
- **File Size**: Optimized for quick loading
- **Rendering**: CSS-based, hardware-accelerated

---

## Troubleshooting:

**Image not showing?**
- Check Settings → Enable Background Image is ON
- Verify file path is correct
- Look for console errors (F12)

**Image too transparent?**
- Increase Opacity slider in Settings
- Try 50-60% for more visibility

**Image blocking code?**
- Decrease Size slider
- Try Bottom-Right position
- Lower opacity to 20-30%

---

Enjoy your kawaii coding experience! 🎀✨
