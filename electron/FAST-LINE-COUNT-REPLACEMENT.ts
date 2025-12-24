// Workspace Line Counter - SUPER FAST PowerShell Version
import { exec } from 'child_process';

let cachedWorkspacePath: string | null = null;
let cachedLineCount: number = 0;
let lastCountTime: number = 0;
const CACHE_DURATION = 30000; // Cache for 30 seconds

function getWorkspaceLineCount(workspacePath: string | null): number {
    if (!workspacePath) return 0;

    const now = Date.now();

    // Return cached value if workspace hasn't changed and cache is still valid
    if (
        cachedWorkspacePath === workspacePath &&
        now - lastCountTime < CACHE_DURATION
    ) {
        return cachedLineCount;
    }

    // New workspace - use super-fast PowerShell counting in background
    if (cachedWorkspacePath !== workspacePath) {
        console.log('📊 Starting super-fast workspace line count via PowerShell...');

        // Return immediately - count in background
        setTimeout(() => {
            const startTime = Date.now();

            // PowerShell command - uses native Windows APIs for maximum speed
            const extensions = '*.js,*.jsx,*.ts,*.tsx,*.py,*.java,*.cpp,*.c,*.h,*.cs,*.go,*.rs,*.rb,*.php,*.swift,*.kt,*.scala,*.html,*.css,*.scss,*.json,*.xml,*.yaml,*.yml,*.md,*.sql,*.sh';
            const escapedPath = workspacePath.replace(/'/g, "''");
            const cmd = `powershell -NoProfile -Command "(Get-ChildItem -Path '${escapedPath}' -Include ${extensions} -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { try { (Get-Content $_.FullName -ErrorAction SilentlyContinue | Measure-Object -Line).Lines } catch { 0 } } | Measure-Object -Sum).Sum"`;

            exec(cmd, { maxBuffer: 1024 * 1024 * 10, timeout: 10000 }, (error, stdout, stderr) => {
                const duration = Date.now() - startTime;

                if (error) {
                    console.error('PowerShell line count error:', error.message);
                    cachedLineCount = 0;
                    return;
                }
                
                const lines = parseInt(stdout.trim()) || 0;

                console.log(`✅ Workspace: ${lines.toLocaleString()} lines (counted in ${duration}ms) ⚡`);

                cachedWorkspacePath = workspacePath;
                cachedLineCount = lines;
                lastCountTime = Date.now();

                // Notify renderer
                if (mainWindow) {
                    mainWindow.webContents.send('workspace:line-count', lines);
                }
            });
        }, 100);

        return 0; // Return immediately
    }

    return cachedLineCount;
}
