// Tab Manager - Multi-file tab support

import { EditorManager } from './editor';
import { SettingsManager } from '../core/settings';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { getFileIcon } from '../utils/file-icons';

interface Tab {
    id: string;
    filePath: string | null;
    fileName: string;
    content: string;
    isModified: boolean;
    isActive: boolean;
    type: 'text' | 'image' | 'pdf' | 'binary' | 'model3d';  // Track file type
    imageData?: string;      // Base64 data URL for images
    imageSize?: number;      // File size for images
    pdfData?: ArrayBuffer;   // Binary data for PDFs
    pdfSize?: number;        // File size for PDFs
    binaryData?: ArrayBuffer;  // Binary data for executables
    binarySize?: number;       // File size for binaries
    modelData?: ArrayBuffer;   // Binary data for 3D models
    modelSize?: number;        // File size for 3D models
}

export class TabManager {
    private tabs: Tab[] = [];
    private activeTabId: string | null = null;
    private editorManager: EditorManager;
    private settingsManager: SettingsManager;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;
    private tabsContainer: HTMLElement | null = null;
    private untitledCounter: number = 1;

    constructor(editorManager: EditorManager, settingsManager: SettingsManager, imagePreview: ImagePreview, binaryViewer: BinaryViewer, modelViewer: ModelViewer) {
        this.editorManager = editorManager;
        this.settingsManager = settingsManager;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;
    }

    init(): void {
        this.tabsContainer = document.getElementById('tabs');
        const scrollContainer = document.getElementById('tabs-container');

        // Enable horizontal scrolling with mouse wheel (like VS Code)
        if (scrollContainer) {
            scrollContainer.addEventListener('wheel', (e) => {
                // Check if there's actually content to scroll
                if (scrollContainer.scrollWidth > scrollContainer.clientWidth) {
                    e.preventDefault();
                    // Smoother scroll with slight acceleration for better feel
                    const scrollSpeed = Math.abs(e.deltaY) > 50 ? e.deltaY * 1.2 : e.deltaY;
                    scrollContainer.scrollLeft += scrollSpeed;
                }
            }, { passive: false });
        }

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

    openModelFile(filePath: string, modelData: ArrayBuffer, modelSize: number): void {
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
            type: 'model3d',
            modelData,
            modelSize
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
            } else if (currentTab && (currentTab.type === 'image' || currentTab.type === 'pdf' || currentTab.type === 'binary' || currentTab.type === 'model3d')) {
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
                // Hide other viewers, show editor
                this.imagePreview.hide();
                this.binaryViewer.hide();
                this.modelViewer.hide();
                this.editorManager.setContent(tab.content, tab.filePath || undefined);
            } else if (tab.type === 'image' && tab.imageData) {
                // Show image preview with the data
                this.imagePreview.showInline(tab.imageData, tab.fileName, tab.filePath || '', tab.imageSize || 0);
                this.binaryViewer.hide();
                this.modelViewer.hide();
            } else if (tab.type === 'pdf' && tab.pdfData) {
                // Show PDF preview with the data
                this.imagePreview.showPdf(tab.pdfData, tab.fileName, tab.filePath || '', tab.pdfSize || 0);
                this.binaryViewer.hide();
                this.modelViewer.hide();
            } else if (tab.type === 'binary' && tab.binaryData) {
                // Show binary viewer with the data
                this.imagePreview.hide();
                this.modelViewer.hide();
                this.binaryViewer.showBinary(tab.binaryData, tab.fileName, tab.filePath || '', tab.binarySize || 0);
            } else if (tab.type === 'model3d' && tab.modelData) {
                // Show 3D model viewer with the data
                this.imagePreview.hide();
                this.binaryViewer.hide();
                this.modelViewer.showModel(tab.modelData, tab.fileName, tab.filePath || '', tab.modelSize || 0);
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

        // CRITICAL FIX: Confirm before closing modified tabs
        if (tab.isModified && tab.type === 'text') {
            const fileName = tab.fileName || 'Untitled';
            const message = `Do you want to save the changes you made to ${fileName}?\n\nYour changes will be lost if you don't save them.`;

            // Use native window.confirm for now (can be replaced with custom dialog)
            const result = window.confirm(message);

            if (result) {
                // User clicked OK - save the file
                this.saveCurrentTab().then(() => {
                    this.closeTabWithoutConfirmation(tabId);
                });
                return;
            } else {
                // User clicked Cancel - don't close
                // Note: window.confirm doesn't support 3-button dialog
                // For proper "Save"/"Don't Save"/"Cancel", need custom modal
                // For now, Cancel means don't close
                return;
            }
        }

        this.closeTabWithoutConfirmation(tabId);
    }

    private closeTabWithoutConfirmation(tabId: string): void {
        const tabIndex = this.tabs.findIndex(t => t.id === tabId);
        if (tabIndex === -1) return;

        const tab = this.tabs[tabIndex];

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
            tabEl.setAttribute('data-title', tab.fileName); // Tooltip content
            tabEl.draggable = true; // Enable drag

            // Get file icon
            const icon = this.getFileIcon(tab.fileName);

            tabEl.innerHTML = `
        <span class="tab-icon">${icon}</span>
        <span class="tab-name">${tab.fileName}</span>
        ${tab.isModified ? '<span class="tab-modified">●</span>' : ''}
        <button class="tab-close" title="Close">×</button>
      `;

            // Create tooltip element
            const tooltip = document.createElement('div');
            tooltip.className = 'tab-tooltip';
            tooltip.textContent = tab.fileName;
            tabEl.appendChild(tooltip);

            // Show/hide tooltip on hover
            tabEl.addEventListener('mouseenter', () => {
                tooltip.classList.add('visible');
            });

            tabEl.addEventListener('mouseleave', () => {
                tooltip.classList.remove('visible');
            });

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


    // Use shared utility for file icons
    private getFileIcon(fileName: string): string {
        return getFileIcon(fileName);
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

    /**
     * MEMORY LEAK FIX: Dispose all tabs and clean up resources
     */
    dispose(): void {
        // Clear all tabs
        this.tabs.forEach(tab => {
            // If tab has Monaco model references, they're managed by EditorManager
            // Just clear the data
        });
        this.tabs = [];
        this.activeTabId = null;
        this.tabsContainer = null;
    }
}
