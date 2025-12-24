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

    // NEW WORKSPACE: Defer counting to background to prevent UI freeze!
    if (cachedWorkspacePath !== workspacePath) {
        console.log('📊 Deferring workspace line count to background...');

        // Return 0 immediately, count in background
        setTimeout(() => {
            try {
                filesProcessed = 0;
                countStartTime = Date.now();

                const startTime = Date.now();
                const lineCount = countWorkspaceLines(workspacePath);
                const duration = Date.now() - startTime;

                if (filesProcessed >= MAX_FILES_TO_COUNT) {
                    console.log(`⚠️ Workspace too large, counted ${filesProcessed.toLocaleString()} files (limit: ${MAX_FILES_TO_COUNT}).`);
                }

                console.log(`✅ Workspace: ${lineCount.toLocaleString()} lines from ${filesProcessed.toLocaleString()} files (${duration}ms)`);

                cachedWorkspacePath = workspacePath;
                cachedLineCount = lineCount;
                lastCountTime = Date.now();

                if (mainWindow) {
                    mainWindow.webContents.send('workspace:line-count', lineCount);
                }
            } catch (error) {
                console.error('Error counting workspace lines:', error);
            }
        }, 100);

        return 0; // Return immediately - folder opens instantly!
    }

    // Cache expired but same workspace - recalculate
    try {
        filesProcessed = 0;
        countStartTime = now;

        const lineCount = countWorkspaceLines(workspacePath);

        if (filesProcessed >= MAX_FILES_TO_COUNT) {
            console.log(`⚠️ Workspace too large, counted ${filesProcessed} files (limit: ${MAX_FILES_TO_COUNT}). Line count is approximate.`);
        }

        if (now - countStartTime > MAX_COUNT_TIME - 1000) {
            console.log(`⚠️ Workspace line counting took too long. Line count is approximate.`);
        }

        cachedWorkspacePath = workspacePath;
        cachedLineCount = lineCount;
        lastCountTime = now;

        console.log(`Workspace line count: ${lineCount} lines from ${filesProcessed} files`);
        return lineCount;
    } catch (error) {
        console.error('Critical error counting workspace lines:', error);
        return 0;
    }
}
