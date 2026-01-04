
import { marked } from 'marked';

export class MarkdownPreview {
    private container: HTMLElement | null = null;
    private currentFilePath: string | null = null;
    private currentContent: string = '';
    private editorToHide: HTMLElement | null = null;
    private parentContainer: HTMLElement | null = null;

    constructor() {
        // Configure marked options if needed
        marked.setOptions({
            gfm: true,
            breaks: true
        });
    }

    static isMarkdownFile(fileName: string): boolean {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        return ['md', 'markdown', 'mdown', 'mkd'].includes(ext);
    }

    init(): void {
        this.container = document.getElementById('markdown-preview-container');
        if (!this.container) {
            this.createContainer();
        }
        this.setupEventListeners();
    }

    private createContainer(): void {
        const container = document.createElement('div');
        container.id = 'markdown-preview-container';
        container.className = 'markdown-preview-container hidden';
        container.innerHTML = `
            <div class="markdown-preview-header">
                <div class="markdown-preview-title">
                    <span class="material-icons preview-icon">description</span>
                    <span class="markdown-preview-name">Preview</span>
                </div>
                <div class="markdown-preview-controls">
                     <button class="markdown-preview-btn" id="md-edit-btn" title="Edit Source">
                        <span class="material-icons">edit</span>
                    </button>
                    <button class="markdown-preview-btn" id="md-refresh-btn" title="Refresh">
                        <span class="material-icons">refresh</span>
                    </button>
                </div>
            </div>
            <div class="markdown-preview-content markdown-body" id="markdown-content"></div>
        `;

        // Style injection if not handled by build system
        // Assuming we import css in main or letting vite handle it.
        // For now, I'll rely on global Styles or import in main.ts

        // Append to body initially, will be reparented
        document.body.appendChild(container);
        this.container = container;
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const editBtn = this.container.querySelector('#md-edit-btn');
        const refreshBtn = this.container.querySelector('#md-refresh-btn');

        editBtn?.addEventListener('click', () => {
            if (this.currentFilePath) {
                // Dispatch event to switch to edit mode
                window.dispatchEvent(new CustomEvent('markdown-edit', {
                    detail: { path: this.currentFilePath }
                }));
            }
        });

        refreshBtn?.addEventListener('click', () => {
            this.render();
        });
    }

    showInline(content: string, fileName: string, filePath: string, parent: HTMLElement, editorToHide: HTMLElement): void {
        if (!this.container) {
            this.createContainer();
            this.setupEventListeners();
        }

        // Reparent if needed
        if (this.container && this.container.parentElement !== parent) {
            parent.appendChild(this.container);
        }

        this.currentContent = content;
        this.currentFilePath = filePath;
        this.editorToHide = editorToHide;
        this.parentContainer = parent;

        // Update Header
        const nameEl = this.container?.querySelector('.markdown-preview-name');
        if (nameEl) nameEl.textContent = fileName;

        // Render Content
        this.render();

        // Show Container
        this.container?.classList.remove('hidden');
        // Show Container
        this.container?.classList.remove('hidden');

        // Hide Editor
        if (this.editorToHide) {
            this.editorToHide.classList.add('hidden');
        }
    }

    private async render(): Promise<void> {
        console.log('[MarkdownPreview] Render called');
        const contentEl = this.container?.querySelector('#markdown-content');
        if (contentEl) {
            try {
                if (typeof marked === 'undefined') {
                    console.error('marked library is undefined!');
                    contentEl.innerHTML = '<p class="error">Error: marked library not loaded</p>';
                    return;
                }

                // Handle different import styles of marked
                const parser = (marked as any).parse || marked;
                const html = await parser(this.currentContent);
                contentEl.innerHTML = html;
            } catch (e) {
                console.error('Failed to parse markdown:', e);
                contentEl.innerHTML = `<p class="error">Error rendering markdown: ${e}</p>`;
            }
        }
    }

    hide(): void {
        this.container?.classList.add('hidden');
        if (this.editorToHide) {
            this.editorToHide.classList.remove('hidden');
        }
    }
}
