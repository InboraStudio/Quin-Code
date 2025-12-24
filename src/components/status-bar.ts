// Status Bar Component - Display file info, cursor position, language, etc.

export class StatusBar {
    private filePathEl: HTMLElement | null = null;
    private cursorEl: HTMLElement | null = null;
    private selectionEl: HTMLElement | null = null;
    private languageEl: HTMLElement | null = null;
    private encodingEl: HTMLElement | null = null;
    private eolEl: HTMLElement | null = null;
    private messageTimeout: number | null = null;

    constructor() {
        this.initElements();
    }

    private initElements(): void {
        this.filePathEl = document.getElementById('status-file-path');
        this.cursorEl = document.getElementById('status-cursor');
        this.selectionEl = document.getElementById('status-selection');
        this.languageEl = document.getElementById('status-language');
        this.encodingEl = document.getElementById('status-encoding');
        this.eolEl = document.getElementById('status-eol');
    }

    setFilePath(path: string): void {
        if (this.filePathEl) {
            if (!path || path === 'Ready') {
                this.filePathEl.innerHTML = 'Ready';
                return;
            }

            // Create breadcrumb from path
            const breadcrumb = this.createBreadcrumb(path);
            this.filePathEl.innerHTML = breadcrumb;
        }
    }

    private createBreadcrumb(path: string): string {
        // Split path into segments
        const separator = path.includes('\\') ? '\\' : '/';
        const segments = path.split(separator).filter(s => s);

        // Build breadcrumb HTML
        const breadcrumbParts: string[] = [];

        segments.forEach((segment, index) => {
            const isLast = index === segments.length - 1;
            const isFirst = index === 0;

            // Determine icon based on position
            let icon = '';
            if (isFirst && segment.includes(':')) {
                // Drive letter (Windows)
                icon = '<span class="material-icons breadcrumb-icon">storage</span>';
            } else if (isLast) {
                // File
                icon = '<span class="material-icons breadcrumb-icon">description</span>';
            } else {
                // Folder
                icon = '<span class="material-icons breadcrumb-icon">folder</span>';
            }

            // Create segment HTML
            const segmentClass = isLast ? 'breadcrumb-segment breadcrumb-file' : 'breadcrumb-segment';
            breadcrumbParts.push(`
                <span class="${segmentClass}">
                    ${icon}
                    <span class="breadcrumb-text">${segment}</span>
                </span>
            `);

            // Add separator if not last
            if (!isLast) {
                breadcrumbParts.push('<span class="breadcrumb-separator">/</span>');
            }
        });

        return `<div class="breadcrumb-container">${breadcrumbParts.join('')}</div>`;
    }

    setCursor(line: number, column: number): void {
        if (this.cursorEl) {
            this.cursorEl.textContent = `Ln ${line}, Col ${column}`;
        }
    }

    setSelection(charCount: number): void {
        if (this.selectionEl) {
            this.selectionEl.textContent = `${charCount} selected`;
            this.selectionEl.style.display = '';
        }
    }

    clearSelection(): void {
        if (this.selectionEl) {
            this.selectionEl.textContent = '';
            this.selectionEl.style.display = 'none';
        }
    }

    setLanguage(language: string): void {
        if (this.languageEl) {
            this.languageEl.textContent = language;
        }
    }

    setEncoding(encoding: string): void {
        if (this.encodingEl) {
            this.encodingEl.textContent = encoding;
        }
    }

    setEOL(eol: string): void {
        if (this.eolEl) {
            this.eolEl.textContent = eol;
        }
    }

    showMessage(message: string, duration: number = 3000): void {
        if (this.filePathEl) {
            // Clear existing timeout
            if (this.messageTimeout) {
                clearTimeout(this.messageTimeout);
            }

            // Show message
            const originalContent = this.filePathEl.textContent;
            this.filePathEl.textContent = message;
            this.filePathEl.classList.add('status-message');

            // Restore after duration
            this.messageTimeout = window.setTimeout(() => {
                if (this.filePathEl) {
                    this.filePathEl.textContent = originalContent;
                    this.filePathEl.classList.remove('status-message');
                }
                this.messageTimeout = null;
            }, duration);
        }
    }

    updateCursorFromEditor(editor: any): void {
        const position = editor.getPosition();
        if (position) {
            this.setCursor(position.lineNumber, position.column);
        }
    }

    updateLanguageFromModel(model: any): void {
        const language = model.getLanguageId();
        const languageMap: Record<string, string> = {
            'javascript': 'JavaScript',
            'typescript': 'TypeScript',
            'html': 'HTML',
            'css': 'CSS',
            'json': 'JSON',
            'markdown': 'Markdown',
            'python': 'Python',
            'java': 'Java',
            'cpp': 'C++',
            'csharp': 'C#',
            'go': 'Go',
            'rust': 'Rust',
            'ruby': 'Ruby',
            'php': 'PHP'
        };

        this.setLanguage(languageMap[language] || language.toUpperCase());
    }

    // Discord Integration
    setupDiscord(discordRpc: any): void { // Using any to avoid circular dependency issues if types aren't perfect yet
        const discordEl = document.getElementById('status-discord');
        if (!discordEl) return;

        // Initial update
        this.updateDiscordStatus(discordEl, discordRpc.getStatus());

        // Listen for status changes
        discordRpc.onStatusChange((status: string) => {
            this.updateDiscordStatus(discordEl, status);
        });

        // Click handler
        discordEl.addEventListener('click', () => {
            const status = discordRpc.getStatus();
            if (status === 'disconnected' || status === 'error') {
                discordRpc.connect();
            } else if (status === 'connected' || status === 'connecting') {
                discordRpc.disconnect();
            }
        });
    }

    private updateDiscordStatus(el: HTMLElement, status: string): void {
        el.className = 'status-item discord-status'; // Reset classes

        let text = 'Discord: Offline';
        let indicatorClass = 'status-indicator error'; // Red

        if (status === 'connecting') {
            text = 'Discord: Connecting...';
            indicatorClass = 'status-indicator warning'; // Yellow
        } else if (status === 'connected') {
            text = 'Discord: Connected';
            indicatorClass = 'status-indicator success'; // Green
        }

        el.innerHTML = `
            <span class="${indicatorClass}"></span>
            <span>${text}</span>
        `;
    }
}
