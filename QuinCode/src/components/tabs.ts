// Tab Manager - Multi-file tab support

import { EditorManager } from './editor';
import { SettingsManager } from '../core/settings';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';

interface Tab {
    id: string;
    filePath: string | null;
    fileName: string;
    content: string;
    isModified: boolean;
    isActive: boolean;
    type: 'text' | 'image' | 'pdf' | 'binary';  // Track file type
    imageData?: string;      // Base64 data URL for images
    imageSize?: number;      // File size for images
    pdfData?: ArrayBuffer;   // Binary data for PDFs
    pdfSize?: number;        // File size for PDFs
    binaryData?: ArrayBuffer;  // Binary data for executables
    binarySize?: number;       // File size for binaries
}

export class TabManager {
    private tabs: Tab[] = [];
    private activeTabId: string | null = null;
    private editorManager: EditorManager;
    private settingsManager: SettingsManager;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private tabsContainer: HTMLElement | null = null;
    private untitledCounter: number = 1;

    constructor(editorManager: EditorManager, settingsManager: SettingsManager, imagePreview: ImagePreview, binaryViewer: BinaryViewer) {
        this.editorManager = editorManager;
        this.settingsManager = settingsManager;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
    }

    init(): void {
        this.tabsContainer = document.getElementById('tabs');

        // Listen for editor content changes (only for text tabs)
        this.editorManager.onChange((_content, isModified) => {
            if (this.activeTabId) {
                const tab = this.tabs.find(t => t.id === this.activeTabId);
                if (tab && tab.type === 'text') {
                    tab.isModified = isModified;
                    tab.content = this.editorManager.getContent();
                    this.renderTabs();
                }
            }
        });
    }

    createNewTab(): void {
        const id = this.generateId();
        const fileName = `Untitled-${this.untitledCounter++}`;

        const tab: Tab = {
            id,
            filePath: null,
            fileName,
            content: '',
            isModified: false,
            isActive: true,
            type: 'text'
        };

        // Deactivate current tab and save its content
        this.saveCurrentTabContent();

        this.tabs.push(tab);
        this.setActiveTab(id);
        this.editorManager.setContent('', undefined);
        this.hideWelcomeScreen();
        this.editorManager.focus();
    }

    openFile(filePath: string, content: string): void {
        // Check if file is already open
        const existingTab = this.tabs.find(t => t.filePath === filePath);
        if (existingTab) {
            this.setActiveTab(existingTab.id);
            return;
        }

        const id = this.generateId();
        const fileName = filePath.split(/[/\\]/).pop() || filePath;

        const tab: Tab = {
            id,
            filePath,
            fileName,
            content,
            isModified: false,
            isActive: true,
            type: 'text'
        };

        // Deactivate current tab and save its content
        this.saveCurrentTabContent();

        this.tabs.push(tab);
        this.setActiveTab(id);
        this.editorManager.setContent(content, filePath);
        this.hideWelcomeScreen();
        this.editorManager.focus();
    }

    openImageFile(filePath: string, imageData: string, imageSize: number): void {
        // Check if file is already open
        const existingTab = this.tabs.find(t => t.filePath === filePath);
        if (existingTab) {
            this.setActiveTab(existingTab.id);
            return;
        }

        const id = this.generateId();
        const fileName = filePath.split(/[/\\]/).pop() || filePath;

        const tab: Tab = {
            id,
            filePath,
            fileName,
            content: '',
            isModified: false,
            isActive: true,
            type: 'image',
            imageData,
            imageSize
        };

        // Deactivate current tab and save its content
        this.saveCurrentTabContent();

        this.tabs.push(tab);
        this.setActiveTab(id);
        this.hideWelcomeScreen();
    }

    openPdfFile(filePath: string, pdfData: ArrayBuffer, pdfSize: number): void {
        // Check if file is already open
        const existingTab = this.tabs.find(t => t.filePath === filePath);
        if (existingTab) {
            this.setActiveTab(existingTab.id);
            return;
        }

        const id = this.generateId();
        const fileName = filePath.split(/[/\\]/).pop() || filePath;

        const tab: Tab = {
            id,
            filePath,
            fileName,
            content: '',
            isModified: false,
            isActive: true,
            type: 'pdf',
            pdfData,
            pdfSize
        };

        // Deactivate current tab and save its content
        this.saveCurrentTabContent();

        this.tabs.push(tab);
        this.setActiveTab(id);
        this.hideWelcomeScreen();
    }

    openBinaryFile(filePath: string, binaryData: ArrayBuffer, binarySize: number): void {
        // Check if file is already open
        const existingTab = this.tabs.find(t => t.filePath === filePath);
        if (existingTab) {
            this.setActiveTab(existingTab.id);
            return;
        }

        const id = this.generateId();
        const fileName = filePath.split(/[/\\]/).pop() || filePath;

        const tab: Tab = {
            id,
            filePath,
            fileName,
            content: '',
            isModified: false,
            isActive: true,
            type: 'binary',
            binaryData,
            binarySize
        };

        // Deactivate current tab and save its content
        this.saveCurrentTabContent();

        this.tabs.push(tab);
        this.setActiveTab(id);
        this.hideWelcomeScreen();
    }

    private saveCurrentTabContent(): void {
        if (this.activeTabId) {
            const currentTab = this.tabs.find(t => t.id === this.activeTabId);
            if (currentTab && currentTab.type === 'text') {
                currentTab.content = this.editorManager.getContent();
                currentTab.isModified = this.editorManager.isContentModified();
                currentTab.isActive = false;
            } else if (currentTab && (currentTab.type === 'image' || currentTab.type === 'pdf' || currentTab.type === 'binary')) {
                currentTab.isActive = false;
            }
        }
    }

    setActiveTab(tabId: string): void {
        // Save current tab content first
        this.saveCurrentTabContent();

        // Deactivate all tabs
        this.tabs.forEach(t => t.isActive = false);

        // Activate the selected tab
        const tab = this.tabs.find(t => t.id === tabId);
        if (tab) {
            tab.isActive = true;
            this.activeTabId = tabId;

            // Show appropriate content based on tab type
            if (tab.type === 'text') {
                // Hide image preview, show editor
                this.imagePreview.hide();
                this.editorManager.setContent(tab.content, tab.filePath || undefined);
            } else if (tab.type === 'image' && tab.imageData) {
                // Show image preview with the data
                this.imagePreview.showInline(tab.imageData, tab.fileName, tab.filePath || '', tab.imageSize || 0);
                this.binaryViewer.hide();
            } else if (tab.type === 'pdf' && tab.pdfData) {
                // Show PDF preview with the data
                this.imagePreview.showPdf(tab.pdfData, tab.fileName, tab.filePath || '', tab.pdfSize || 0);
                this.binaryViewer.hide();
            } else if (tab.type === 'binary' && tab.binaryData) {
                // Show binary viewer with the data
                this.imagePreview.hide();
                this.binaryViewer.showBinary(tab.binaryData, tab.fileName, tab.filePath || '', tab.binarySize || 0);
            }

            this.renderTabs();
        }
    }

    async saveCurrentTab(): Promise<void> {
        const tab = this.tabs.find(t => t.id === this.activeTabId);
        if (!tab) return;

        tab.content = this.editorManager.getContent();

        if (tab.filePath) {
            // Save to existing file
            const result = await window.electronAPI.writeFile(tab.filePath, tab.content);
            if (result.success) {
                tab.isModified = false;
                this.editorManager.markSaved();
                this.renderTabs();
            }
        } else {
            // No file path, need to save as
            await this.saveCurrentTabAs();
        }
    }

    async saveCurrentTabAs(): Promise<void> {
        const tab = this.tabs.find(t => t.id === this.activeTabId);
        if (!tab) return;

        tab.content = this.editorManager.getContent();
        const defaultPath = tab.filePath || tab.fileName;

        const savedPath = await window.electronAPI.saveFile(defaultPath, tab.content);
        if (savedPath) {
            tab.filePath = savedPath;
            tab.fileName = savedPath.split(/[/\\]/).pop() || savedPath;
            tab.isModified = false;
            this.editorManager.setFilePath(savedPath);
            this.editorManager.markSaved();
            this.renderTabs();
        }
    }

    closeTab(tabId: string): void {
        const tabIndex = this.tabs.findIndex(t => t.id === tabId);
        if (tabIndex === -1) return;

        const tab = this.tabs[tabIndex];

        // TODO: Prompt to save if modified
        if (tab.isModified) {
            // For now, just close. Could add confirmation dialog later.
        }

        this.tabs.splice(tabIndex, 1);

        // If we closed the active tab, activate another one
        if (tab.isActive && this.tabs.length > 0) {
            const newActiveIndex = Math.min(tabIndex, this.tabs.length - 1);
            this.setActiveTab(this.tabs[newActiveIndex].id);
        } else if (this.tabs.length === 0) {
            this.activeTabId = null;
            this.showWelcomeScreen();
            this.editorManager.setContent('', undefined);
        }

        this.renderTabs();
    }

    closeCurrentTab(): void {
        if (this.activeTabId) {
            this.closeTab(this.activeTabId);
        }
    }

    nextTab(): void {
        if (this.tabs.length <= 1) return;

        const currentIndex = this.tabs.findIndex(t => t.id === this.activeTabId);
        const nextIndex = (currentIndex + 1) % this.tabs.length;
        this.setActiveTab(this.tabs[nextIndex].id);
    }

    prevTab(): void {
        if (this.tabs.length <= 1) return;

        const currentIndex = this.tabs.findIndex(t => t.id === this.activeTabId);
        const prevIndex = currentIndex === 0 ? this.tabs.length - 1 : currentIndex - 1;
        this.setActiveTab(this.tabs[prevIndex].id);
    }

    switchToTab(index: number): void {
        if (index >= 0 && index < this.tabs.length) {
            this.setActiveTab(this.tabs[index].id);
        }
    }

    private renderTabs(): void {
        if (!this.tabsContainer) return;

        this.tabsContainer.innerHTML = '';

        this.tabs.forEach(tab => {
            const tabEl = document.createElement('div');
            tabEl.className = `tab ${tab.isActive ? 'active' : ''} ${tab.isModified ? 'modified' : ''}`;
            tabEl.dataset.tabId = tab.id;
            tabEl.draggable = true; // Enable drag

            // Get file icon
            const icon = this.getFileIcon(tab.fileName);

            tabEl.innerHTML = `
        <span class="tab-icon">${icon}</span>
        <span class="tab-name">${tab.fileName}</span>
        ${tab.isModified ? '<span class="tab-modified">●</span>' : ''}
        <button class="tab-close" title="Close">×</button>
      `;

            // Click to activate
            tabEl.addEventListener('click', (e) => {
                if (!(e.target as HTMLElement).classList.contains('tab-close')) {
                    this.setActiveTab(tab.id);
                }
            });

            // Close button
            const closeBtn = tabEl.querySelector('.tab-close');
            closeBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeTab(tab.id);
            });

            // Middle click to close
            tabEl.addEventListener('auxclick', (e) => {
                if (e.button === 1) {
                    e.preventDefault();
                    this.closeTab(tab.id);
                }
            });

            // Drag and Drop Events
            tabEl.addEventListener('dragstart', (e) => {
                e.dataTransfer?.setData('text/plain', tab.id);
                tabEl.classList.add('dragging');
                // Set effect allowed
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'move';
                }
            });

            tabEl.addEventListener('dragend', () => {
                tabEl.classList.remove('dragging');
                this.tabsContainer?.querySelectorAll('.tab').forEach(t => t.classList.remove('drag-over'));
            });

            tabEl.addEventListener('dragover', (e) => {
                e.preventDefault(); // Allow drop
                e.dataTransfer!.dropEffect = 'move';
                tabEl.classList.add('drag-over');
            });

            tabEl.addEventListener('dragleave', () => {
                tabEl.classList.remove('drag-over');
            });

            tabEl.addEventListener('drop', (e) => {
                e.preventDefault();
                tabEl.classList.remove('drag-over');
                const sourceId = e.dataTransfer?.getData('text/plain');
                if (sourceId && sourceId !== tab.id) {
                    this.reorderTabs(sourceId, tab.id);
                }
            });

            this.tabsContainer?.appendChild(tabEl);
        });
    }

    // Handle reordering of tabs
    private reorderTabs(sourceId: string, targetId: string): void {
        const sourceIndex = this.tabs.findIndex(t => t.id === sourceId);
        const targetIndex = this.tabs.findIndex(t => t.id === targetId);

        if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) return;

        // Move element in array
        const [movedTab] = this.tabs.splice(sourceIndex, 1);
        this.tabs.splice(targetIndex, 0, movedTab);

        // Re-render
        this.renderTabs();

        // Ensure active tab remains active (render handles class, but logic might need refresh if needed)
        // No extra action needed as active state is in the object
    }


    private getFileIcon(fileName: string): string {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        const lowerName = fileName.toLowerCase();

        // Icon mapping for special files and extensions
        const iconMap: Record<string, string> = {
            // Special files
            'readme.md': 'icons8-folded-booklet-100.png',
            'license': 'icons8-certificate-100.png',
            'license.md': 'icons8-certificate-100.png',
            '.gitignore': 'icons8-github-100.png',
            'dockerfile': 'icons8-docker-100.png',
            'package.json': 'icons8-box-100.png',
            'package-lock.json': 'icons8-padlock-100.png',
            'tsconfig.json': 'icons8-settings-100.png',
            'tsconfig.node.json': 'icons8-settings-100.png',
            'vite.config.ts': 'icons8-lightning-bolt-100.png',
            'vite.config.js': 'icons8-lightning-bolt-100.png',
            '.env': 'icons8-security-configuration-100.png',

            // Code files
            'ts': 'icons8-code-file-100.png',
            'tsx': 'icons8-code-file-100.png',
            'js': 'icons8-source-code-100.png',
            'jsx': 'icons8-source-code-100.png',
            'py': 'icons8-programming-100.png',
            'java': 'icons8-programming-100.png',
            'c': 'icons8-code-100.png',
            'cpp': 'icons8-code-100.png',
            'cc': 'icons8-code-100.png',
            'cxx': 'icons8-code-100.png',
            'h': 'icons8-code-file-100.png',
            'hpp': 'icons8-code-file-100.png',
            'cs': 'icons8-code-100.png',
            'go': 'icons8-code-100.png',
            'rs': 'icons8-code-100.png',
            'rb': 'icons8-code-100.png',
            'php': 'icons8-code-100.png',

            // Markup & Styles
            'html': 'icons8-web-design-100.png',
            'htm': 'icons8-web-design-100.png',
            'css': 'icons8-edit-image-100.png',
            'scss': 'icons8-edit-image-100.png',
            'sass': 'icons8-edit-image-100.png',
            'less': 'icons8-edit-image-100.png',
            'xml': 'icons8-code-file-100.png',
            'svg': 'icons8-image-100.png',

            // Data files
            'json': 'icons8-document-100.png',
            'yaml': 'icons8-document-100.png',
            'yml': 'icons8-document-100.png',
            'toml': 'icons8-document-100.png',
            'ini': 'icons8-document-100.png',
            'cfg': 'icons8-control-panel-100.png',
            'sql': 'icons8-database-administrator-100.png',

            // Documentation
            'md': 'icons8-note-100.png',
            'txt': 'icons8-file-100.png',
            'log': 'icons8-file-100.png',
            'pdf': 'icons8-pdf-100.png',

            // Scripts
            'sh': 'icons8-console-100.png',
            'bash': 'icons8-console-100.png',
            'zsh': 'icons8-console-100.png',
            'ps1': 'icons8-console-100.png',
            'bat': 'icons8-console-100.png',
            'cmd': 'icons8-console-100.png',

            // Images
            'png': 'icons8-picture-100.png',
            'jpg': 'icons8-picture-100.png',
            'jpeg': 'icons8-picture-100.png',
            'gif': 'icons8-picture-100.png',
            'webp': 'icons8-picture-100.png',
            'ico': 'icons8-image-file-100.png',

            // Archives
            'zip': 'icons8-zip-100.png',
            'rar': 'icons8-box-100.png',
            'tar': 'icons8-box-100.png',
            'gz': 'icons8-box-100.png',
            '7z': 'icons8-box-100.png',

            // Lock files
            'lock': 'icons8-lock-100.png'
        };

        // Check for special file names first
        if (iconMap[lowerName]) {
            return `<img src="./utility Icons/${iconMap[lowerName]}" class="file-type-icon" alt="${fileName}">`;
        }

        // Check by extension
        const iconFile = iconMap[ext] || 'icons8-file-100.png';
        return `<img src="./utility Icons/${iconFile}" class="file-type-icon" alt="${fileName}">`;
    }

    private generateId(): string {
        return `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    private hideWelcomeScreen(): void {
        document.getElementById('welcome-screen')?.classList.add('hidden');
    }

    private showWelcomeScreen(): void {
        document.getElementById('welcome-screen')?.classList.remove('hidden');
    }

    getTabs(): Tab[] {
        return this.tabs;
    }

    getActiveTab(): Tab | null {
        return this.tabs.find(t => t.id === this.activeTabId) || null;
    }
}
