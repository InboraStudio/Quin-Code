// Find and Replace Panel

import { EditorManager } from './editor';

export class FindReplace {
    private editorManager: EditorManager;
    private panel: HTMLElement | null = null;
    private findInput: HTMLInputElement | null = null;
    private replaceInput: HTMLInputElement | null = null;
    private countDisplay: HTMLElement | null = null;
    private isVisible: boolean = false;
    private mode: 'find' | 'replace' = 'find';

    constructor(editorManager: EditorManager) {
        this.editorManager = editorManager;
    }

    init(): void {
        this.panel = document.getElementById('find-replace-panel');
        this.findInput = document.getElementById('find-input') as HTMLInputElement;
        this.replaceInput = document.getElementById('replace-input') as HTMLInputElement;
        this.countDisplay = document.getElementById('find-count');

        // Setup event listeners
        this.setupListeners();
    }

    private setupListeners(): void {
        // Find input change
        this.findInput?.addEventListener('input', () => {
            this.updateMatchCount();
        });

        // Find on Enter
        this.findInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) {
                    this.findPrev();
                } else {
                    this.findNext();
                }
            } else if (e.key === 'Escape') {
                this.hide();
            }
        });

        // Replace input Enter
        this.replaceInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.replace();
            } else if (e.key === 'Escape') {
                this.hide();
            }
        });

        // Button listeners
        document.getElementById('find-prev')?.addEventListener('click', () => this.findPrev());
        document.getElementById('find-next')?.addEventListener('click', () => this.findNext());
        document.getElementById('replace-one')?.addEventListener('click', () => this.replace());
        document.getElementById('replace-all')?.addEventListener('click', () => this.replaceAll());
        document.getElementById('find-close')?.addEventListener('click', () => this.hide());
    }

    show(mode: 'find' | 'replace' = 'find'): void {
        this.mode = mode;
        this.isVisible = true;

        if (this.panel) {
            this.panel.classList.remove('hidden');

            // Show/hide replace section based on mode
            const replaceSection = this.panel.querySelector('.replace-section') as HTMLElement;
            if (replaceSection) {
                replaceSection.style.display = mode === 'replace' ? 'flex' : 'none';
            }
        }

        // Focus find input
        this.findInput?.focus();
        this.findInput?.select();

        // Update count
        this.updateMatchCount();
    }

    hide(): void {
        this.isVisible = false;
        this.panel?.classList.add('hidden');
        this.editorManager.focus();
    }

    toggle(mode: 'find' | 'replace' = 'find'): void {
        if (this.isVisible && this.mode === mode) {
            this.hide();
        } else {
            this.show(mode);
        }
    }

    private updateMatchCount(): void {
        const searchText = this.findInput?.value || '';
        const count = this.editorManager.getMatchCount(searchText);

        if (this.countDisplay) {
            if (!searchText) {
                this.countDisplay.textContent = '';
            } else if (count === 0) {
                this.countDisplay.textContent = 'No results';
                this.countDisplay.classList.add('no-results');
            } else {
                this.countDisplay.textContent = `${count} result${count !== 1 ? 's' : ''}`;
                this.countDisplay.classList.remove('no-results');
            }
        }
    }

    findNext(): void {
        const searchText = this.findInput?.value || '';
        if (searchText) {
            this.editorManager.findNext(searchText);
        }
    }

    findPrev(): void {
        const searchText = this.findInput?.value || '';
        if (searchText) {
            this.editorManager.findPrev(searchText);
        }
    }

    replace(): void {
        const searchText = this.findInput?.value || '';
        const replaceText = this.replaceInput?.value || '';
        if (searchText) {
            this.editorManager.replace(searchText, replaceText);
            this.updateMatchCount();
        }
    }

    replaceAll(): void {
        const searchText = this.findInput?.value || '';
        const replaceText = this.replaceInput?.value || '';
        if (searchText) {
            const count = this.editorManager.replaceAll(searchText, replaceText);
            this.updateMatchCount();
            if (this.countDisplay) {
                this.countDisplay.textContent = `Replaced ${count} occurrence${count !== 1 ? 's' : ''}`;
            }
        }
    }

    isOpen(): boolean {
        return this.isVisible;
    }
}
