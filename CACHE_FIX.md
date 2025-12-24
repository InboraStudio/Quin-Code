/* Browser Cache Clear Instructions */

The error "SettingsManager not exported" is a browser cache issue.

**Quick Fix:**

In the Electron app window, press:
- **Ctrl + Shift + R** (hard reload)
- OR **Ctrl + Shift + Delete** (clear cache, then reload)
- OR **F12** → Console → Right-click Reload → "Empty Cache and Hard Reload"

**If that doesn't work:**

1. Stop the dev server (Ctrl+C)
2. Delete .vite cache:
   ```powershell
   Remove-Item -Path ".vite" -Recurse -Force -ErrorAction SilentlyContinue
   ```
3. Restart: `npm run dev`
4. Hard reload the app

**Why this happens:**
Vite's dev server uses aggressive caching for performance. When we fixed the TypeScript errors, the browser kept the old broken JavaScript in cache.
