// Global Search Component - Command Palette Style Search UI

import { TabManager } from './tabs';
import { getFileIcon } from '../utils/file-icons';

interface SearchResult {
    resultType: string;
    path: string;
    name: string;
    score: number;
    line?: number;
    column?: number;
    preview?: string;
    kind?: string;
}

interface GroupedResults {
    files: SearchResult[];
    symbols: SearchResult[];
    content: SearchResult[];
}

export class GlobalSearch {
    private container: HTMLElement;
    private overlay: HTMLElement;
    private input: HTMLInputElement;
    private resultsContainer: HTMLElement;
    private tabManager: TabManager;
    private currentResults: SearchResult[] = [];
    private selectedIndex: number = 0;
    private searchTimeout: number | null = null;
    private isOpen: boolean = false;
    private currentWorkspace: string | null = null;
    private abortController: AbortController | null = null;
    private boundGlobalShortcutHandler: ((e: KeyboardEvent) => void) | null = null;
    private currentMode: 'file' | 'content' = 'file';

    constructor(tabManager: TabManager) {
        this.tabManager = tabManager;
        this.container = this.createContainer();
        this.overlay = this.container.querySelector('.search-overlay') as HTMLElement;
        this.input = this.container.querySelector('.search-input') as HTMLInputElement;
        this.resultsContainer = this.container.querySelector('.search-results') as HTMLElement;

        this.init();
    }

    private createContainer(): HTMLElement {
        const container = document.createElement('div');
        container.id = 'global-search-container';
        container.className = 'global-search-container hidden';
        container.innerHTML = `
            <div class="search-overlay"></div>
            <div class="search-palette">
                <div class="search-header">
                    <div class="search-modes">
                        <button class="search-mode-btn active" data-mode="file">Files</button>
                        <button class="search-mode-btn" data-mode="content">Content</button>
                    </div>
                    <div class="search-input-wrapper">
                        <svg class="search-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
                            <circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.5"/>
                            <path d="M11 11L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                        </svg>
                        <input 
                            type="text" 
                            class="search-input" 
                            placeholder="Search files..."
                            spellcheck="false"
                            autocomplete="off"
                        />
                    </div>
                </div>
                <div class="search-results"></div>
                <div class="search-footer">
                    <div class="search-status"></div>
                    <div class="search-shortcuts">
                        <kbd>↑↓</kbd> Navigate
                        <kbd>↵</kbd> Open
                        <kbd>Esc</kbd> Close
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(container);
        return container;
    }

    private init(): void {
        // Input events
        this.input.addEventListener('input', () => this.handleInput());
        this.input.addEventListener('keydown', (e) => this.handleKeydown(e));

        // Overlay click to close
        this.overlay.addEventListener('click', () => this.close());

        // Prevent palette clicks from closing
        const palette = this.container.querySelector('.search-palette');
        palette?.addEventListener('click', (e) => e.stopPropagation());

        // Mode switching
        const modeBtns = this.container.querySelectorAll('.search-mode-btn');
        modeBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                const target = e.currentTarget as HTMLElement;
                const mode = target.dataset.mode as 'file' | 'content';
                this.setMode(mode);
            });
        });

        // Global keyboard shortcuts - using bound handler for proper cleanup
        this.boundGlobalShortcutHandler = (e: KeyboardEvent) => this.handleGlobalShortcut(e);
        document.addEventListener('keydown', this.boundGlobalShortcutHandler);
    }

    private setMode(mode: 'file' | 'content'): void {
        this.currentMode = mode;

        // Update UI buttons
        const btns = this.container.querySelectorAll('.search-mode-btn');
        btns.forEach(btn => {
            if ((btn as HTMLElement).dataset.mode === mode) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });

        // Update placeholder
        this.input.placeholder = mode === 'file' ? 'Search files...' : 'Search in all files...';
        this.input.focus();

        // Re-execute search if input is not empty
        if (this.input.value.trim()) {
            this.handleInput();
        }
    }

    private handleGlobalShortcut(e: KeyboardEvent): void {
        // Ctrl+P - Quick file search
        if (e.ctrlKey && e.key === 'p' && !e.shiftKey) {
            e.preventDefault();
            this.open('file');
        }

        // Ctrl+Shift+F - Global search
        if (e.ctrlKey && e.shiftKey && e.key === 'F') {
            e.preventDefault();
            this.open('all');
        }

        // Escape - Close if open
        if (e.key === 'Escape' && this.isOpen) {
            e.preventDefault();
            this.close();
        }
    }

    public open(mode: 'file' | 'symbol' | 'content' | 'all' = 'file'): void {
        if (this.isOpen) return;

        this.isOpen = true;
        this.container.classList.remove('hidden');
        this.container.classList.add('opening');

        // Set placeholder based on mode
        const placeholders = {
            file: 'Search files...',
            symbol: 'Search symbols... (or use @symbol)',
            content: 'Search in files... (or use #text)',
            all: 'Search files, symbols, or content...'
        };
        this.input.placeholder = placeholders[mode];

        // Focus input
        setTimeout(() => {
            this.input.focus();
            this.input.select();
        }, 100);

        // Get current workspace
        this.updateWorkspace();
    }

    public close(): void {
        if (!this.isOpen) return;

        this.container.classList.add('closing');
        setTimeout(() => {
            this.container.classList.remove('opening', 'closing');
            this.container.classList.add('hidden');
            this.isOpen = false;
            this.input.value = '';
            this.currentResults = [];
            this.selectedIndex = 0;
            this.renderResults();
        }, 200);

        // Cancel any pending search
        if (this.abortController) {
            this.abortController.abort();
            this.abortController = null;
        }
    }

    private handleInput(): void {
        const query = this.input.value.trim();

        // Clear previous timeout
        if (this.searchTimeout) {
            clearTimeout(this.searchTimeout);
        }

        // Debounce search (250ms for better performance during fast typing)
        this.searchTimeout = window.setTimeout(() => {
            this.executeSearch(query);
        }, 250);
    }

    private async executeSearch(query: string): Promise<void> {
        if (!query) {
            this.currentResults = [];
            this.renderResults();
            this.updateStatus('');
            return;
        }

        // Update workspace before search
        this.updateWorkspace();

        if (!this.currentWorkspace) {
            console.warn('No workspace set for search');
            this.updateStatus('Please open a folder first');
            return;
        }

        // Cancel previous search
        if (this.abortController) {
            this.abortController.abort();
        }
        this.abortController = new AbortController();

        try {
            this.updateStatus('Searching...');
            console.log(`🔍 Executing search: "${query}" in ${this.currentWorkspace}`);

            const startTime = performance.now();

            // Handle search mode routing
            let queryToSend = query;
            if (this.currentMode === 'content' && !query.startsWith('#')) {
                queryToSend = '#' + query;
            }

            // Call Rust backend via Electron IPC
            const response = await (window as any).electronAPI.search.query(
                this.currentWorkspace,
                queryToSend,
                {
                    caseSensitive: false,
                    maxResults: 500,
                    includeHidden: false
                }
            );

            const elapsed = Math.round(performance.now() - startTime);

            console.log('Search response:', response);

            if (response.success && response.results) {
                // Normalize data (handle snake_case) and map resultType
                this.currentResults = response.results.map((r: any) => ({
                    ...r,
                    resultType: r.resultType || r.result_type || 'file'
                }));
                this.selectedIndex = 0;
                this.renderResults();
                this.updateStatus(`${response.results.length} results (${elapsed}ms)`);
                console.log(`✅ Found ${response.results.length} results`);
            } else {
                console.error('Search failed:', response.error);
                this.updateStatus('Search failed: ' + (response.error || 'Unknown error'));
            }
        } catch (error) {
            if (error instanceof Error && error.name !== 'AbortError') {
                console.error('Search error:', error);
                this.updateStatus('Error: ' + error.message);
            }
        }
    }

    private renderResults(): void {
        if (this.currentResults.length === 0) {
            this.resultsContainer.innerHTML = `
                <div class="search-empty">
                    <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
                        <circle cx="20" cy="20" r="14" stroke="currentColor" stroke-width="2" opacity="0.3"/>
                        <path d="M30 30L42 42" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.3"/>
                    </svg>
                    <p>No results found</p>
                    <small>Try using <code>@</code> for symbols or <code>#</code> for content</small>
                </div>
            `;
            return;
        }

        // Group results by type
        const grouped = this.groupResults(this.currentResults);

        let html = '';

        // Render files
        if (grouped.files.length > 0) {
            html += `<div class="result-group">
                <div class="result-group-header">
                    📁 Files (${grouped.files.length})
                </div>`;
            html += grouped.files.map((result, idx) =>
                this.renderResultItem(result, this.getGlobalIndex(result))
            ).join('');
            html += '</div>';
        }

        // Render symbols
        if (grouped.symbols.length > 0) {
            html += `<div class="result-group">
                <div class="result-group-header">
                    🔣 Symbols (${grouped.symbols.length})
                </div>`;
            html += grouped.symbols.map((result, idx) =>
                this.renderResultItem(result, this.getGlobalIndex(result))
            ).join('');
            html += '</div>';
        }

        // Render content
        if (grouped.content.length > 0) {
            html += `<div class="result-group">
                <div class="result-group-header">
                    📝 Content (${grouped.content.length})
                </div>`;
            html += grouped.content.map((result, idx) =>
                this.renderResultItem(result, this.getGlobalIndex(result))
            ).join('');
            html += '</div>';
        }

        this.resultsContainer.innerHTML = html;

        // Add click listeners
        this.resultsContainer.querySelectorAll('.search-result-item').forEach((item, idx) => {
            item.addEventListener('click', () => this.selectResult(idx));
        });

        // Scroll selected into view
        this.scrollToSelected();
    }

    private renderResultItem(result: SearchResult, globalIndex: number): string {
        const isSelected = globalIndex === this.selectedIndex;
        const icon = this.getResultIcon(result);
        const highlight = this.highlightMatch(result.name, this.input.value);

        let details = '';
        if (result.resultType === 'symbol' && result.kind) {
            details = `<span class="result-kind">${result.kind}</span>`;
        }
        if (result.line) {
            details += `<span class="result-location">:${result.line}</span>`;
        }
        if (result.preview) {
            details = `<div class="result-preview">${this.highlightMatch(result.preview, this.input.value)}</div>`;
        }

        return `
            <div class="search-result-item ${isSelected ? 'selected' : ''}" data-index="${globalIndex}">
                <div class="result-icon">${icon}</div>
                <div class="result-content">
                    <div class="result-name">${highlight}</div>
                    <div class="result-path">${this.getRelativePath(result.path)}</div>
                    ${details ? `<div class="result-details">${details}</div>` : ''}
                </div>
            </div>
        `;
    }

    private groupResults(results: SearchResult[]): GroupedResults {
        return {
            files: results.filter(r => r.resultType === 'file'),
            symbols: results.filter(r => r.resultType === 'symbol'),
            content: results.filter(r => r.resultType === 'content')
        };
    }

    private getGlobalIndex(result: SearchResult): number {
        return this.currentResults.indexOf(result);
    }

    private getResultIcon(result: SearchResult): string {
        if (result.resultType === 'symbol') {
            const kindIcons: Record<string, string> = {
                'Function': '⚙️',
                'Class': '📦',
                'Interface': '🔷',
                'Struct': '📊',
                'Enum': '🔢',
                'Trait': '🎭',
                'Constant': '📌',
                'Variable': '📝',
                'Method': '⚡'
            };
            return kindIcons[result.kind || ''] || '🔣';
        }

        if (result.resultType === 'content') {
            return '📄';
        }

        // File icon
        return getFileIcon(result.name);
    }

    private highlightMatch(text: string, query: string): string {
        if (!query) return this.escapeHtml(text);

        const escaped = this.escapeHtml(text);
        const pattern = query.replace(/[@#]/g, '').trim();

        if (!pattern) return escaped;

        const regex = new RegExp(`(${this.escapeRegex(pattern)})`, 'gi');
        return escaped.replace(regex, '<mark>$1</mark>');
    }

    private getRelativePath(path: string): string {
        if (!this.currentWorkspace) return path;
        return path.replace(this.currentWorkspace, '').replace(/^[\\\/]/, '');
    }

    private handleKeydown(e: KeyboardEvent): void {
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                this.navigateResults(1);
                break;
            case 'ArrowUp':
                e.preventDefault();
                this.navigateResults(-1);
                break;
            case 'Enter':
                e.preventDefault();
                this.selectResult(this.selectedIndex);
                break;
            case 'Escape':
                e.preventDefault();
                this.close();
                break;
        }
    }

    private navigateResults(direction: number): void {
        if (this.currentResults.length === 0) return;

        this.selectedIndex += direction;

        // Wrap around
        if (this.selectedIndex < 0) {
            this.selectedIndex = this.currentResults.length - 1;
        } else if (this.selectedIndex >= this.currentResults.length) {
            this.selectedIndex = 0;
        }

        // Update UI
        this.resultsContainer.querySelectorAll('.search-result-item').forEach((item, idx) => {
            item.classList.toggle('selected', idx === this.selectedIndex);
        });

        this.scrollToSelected();
    }

    private scrollToSelected(): void {
        const selected = this.resultsContainer.querySelector('.search-result-item.selected');
        if (selected) {
            selected.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }

    private async selectResult(index: number): Promise<void> {
        const result = this.currentResults[index];
        if (!result) return;

        try {
            // Use FileExplorer's openFile method which handles all file types properly
            const fileExplorer = (window as any).fileExplorer;
            if (fileExplorer && fileExplorer.openFile) {
                // Get just the filename from the path
                const fileName = result.path.split(/[/\\]/).pop() || result.name;
                await fileExplorer.openFile(result.path, fileName);

                // If it's a symbol or content match, jump to line after file opens
                if (result.line) {
                    setTimeout(() => {
                        const editor = (window as any).monacoEditor;
                        if (editor) {
                            editor.revealLineInCenter(result.line);
                            editor.setPosition({ lineNumber: result.line, column: result.column || 1 });
                            editor.focus();
                        }
                    }, 200);
                }
            } else {
                console.error('FileExplorer not available for file opening');
            }
        } catch (error) {
            console.error('Failed to open file from search:', error);
        }

        this.close();
    }

    private updateStatus(message: string): void {
        const status = this.container.querySelector('.search-status');
        if (status) {
            status.textContent = message;
        }
    }

    private updateWorkspace(): void {
        // Get current workspace from FileExplorer
        const fileExplorer = (window as any).fileExplorer;
        if (fileExplorer && fileExplorer.rootPath) {
            this.currentWorkspace = fileExplorer.rootPath;
            console.log(`📁 Search workspace set to: ${this.currentWorkspace}`);
        } else {
            // Fallback to global variable
            this.currentWorkspace = (window as any).currentWorkspacePath || null;
            if (!this.currentWorkspace) {
                console.warn('⚠️ No workspace found in FileExplorer or global variable');
            }
        }
    }

    private escapeHtml(text: string): string {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    private escapeRegex(text: string): string {
        return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /**
     * Dispose and cleanup resources
     */
    dispose(): void {
        // Clear search timeout
        if (this.searchTimeout) {
            clearTimeout(this.searchTimeout);
            this.searchTimeout = null;
        }

        // Cancel pending search
        if (this.abortController) {
            this.abortController.abort();
            this.abortController = null;
        }

        // Remove global event listener
        if (this.boundGlobalShortcutHandler) {
            document.removeEventListener('keydown', this.boundGlobalShortcutHandler);
            this.boundGlobalShortcutHandler = null;
        }

        // Remove container from DOM
        if (this.container) {
            this.container.remove();
        }

        // Reset state
        this.isOpen = false;
        this.currentResults = [];
        this.selectedIndex = 0;
    }
}
