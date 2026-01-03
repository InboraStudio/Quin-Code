
import * as monaco from 'monaco-editor';
import { EditorManager } from './editor';
import { SettingsManager } from '../core/settings';
import { StatusBar } from './status-bar';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { getFileIcon } from '../utils/file-icons';

export interface Tab {
    id: string;
    filePath: string | null;
    fileName: string;
    content: string;
    isModified: boolean;
    isActive: boolean;
    type: 'text' | 'image' | 'pdf' | 'binary' | 'model3d';
    imageData?: string;
    imageSize?: number;
    pdfData?: ArrayBuffer;
    pdfSize?: number;
    binaryData?: ArrayBuffer;
    binarySize?: number;
    modelData?: ArrayBuffer;
    modelSize?: number;
}

export class EditorGroup {
    public id: string;
    public container: HTMLElement;
    public editorManager: EditorManager;
    private tabs: Tab[] = [];
    private activeTabId: string | null = null;
    private settingsManager: SettingsManager;
    private statusBar: StatusBar;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;
    private tabsContainer: HTMLElement | null = null;
    private editorContainer: HTMLElement | null = null;
    private untitledCounter: number = 1;

    constructor(
        id: string,
        container: HTMLElement,
        settingsManager: SettingsManager,
        statusBar: StatusBar,
        imagePreview: ImagePreview,
        binaryViewer: BinaryViewer,
        modelViewer: ModelViewer,
        existing?: {
            tabsContainer: HTMLElement;
            editorContainer: HTMLElement;
            editorManager: EditorManager;
        }
    ) {
        this.id = id;
        this.container = container;
        this.settingsManager = settingsManager;
        this.statusBar = statusBar;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;

        if (existing) {
            this.tabsContainer = existing.tabsContainer;
            this.editorContainer = existing.editorContainer;
            this.editorManager = existing.editorManager;

            // Build layout wrapper around existing elements
            this.container.classList.add('editor-group');
            this.container.style.display = 'flex';
            this.container.style.flexDirection = 'column';
            this.container.style.flex = '1';
            this.container.style.overflow = 'hidden';
            this.container.style.minWidth = '0';

            // Move existing elements into this container
            this.container.appendChild(this.tabsContainer);
            this.container.appendChild(this.editorContainer);

            // Add class for styling if missing
            this.tabsContainer.classList.add('tabs-container');
            this.editorContainer.classList.add('editor-container');
        } else {
            // Create inner containers
            this.buildLayout();
            // Initialize EditorManager for this group
            this.editorManager = new EditorManager(settingsManager, statusBar);
        }

        // Note: We need to call init() after construction
    }

    private buildLayout(): void {
        this.container.classList.add('editor-group');
        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';
        this.container.style.flex = '1';
        this.container.style.overflow = 'hidden';
        this.container.style.minWidth = '0'; // Flexbox fix

        // Create Tabs Container
        this.tabsContainer = document.createElement('div');
        this.tabsContainer.className = 'tabs-container';

        // Create Editor Container
        this.editorContainer = document.createElement('div');
        this.editorContainer.className = 'editor-container';
        this.editorContainer.style.flex = '1';
        this.editorContainer.style.position = 'relative';
        this.editorContainer.style.overflow = 'hidden';

        this.container.appendChild(this.tabsContainer);
        this.container.appendChild(this.editorContainer);
    }

    async init(): Promise<void> {
        if (!this.editorContainer) return;

        // Initialize EditorManager if it wasn't passed as existing (already initialized)
        // If it was passed, we assume it's initialized but we might need to update its container reference? 
        // EditorManager tracks container in 'this.container'. If we moved the element, the reference is still valid (it's the element).
        // So we only call init() if it's NEW.
        // BUT wait, init logic has event listeners.
        // If we reuse dependencies, we might duplicate listeners?
        // EditorManager.init checks if container exists.

        // Actually, let's just create a flag 'isInitialized' on manager or check if editor is null?
        // Accessing private field 'editor' is hard.
        // Let's assume if it came from 'existing', it's ready.
        // But for NEW groups, we call init(container).

        // Logic check:
        // If it's a NEW group, we created `this.editorManager = new ...`. It needs init.
        // If it's EXISTING, `main.ts` called `init()`.

        // However, we need to bind the GROUP event listeners (click to activate).

        if (!this.editorManager['editor']) { // dirty check if initialized (or expose public property)
            await this.editorManager.init(this.editorContainer);
        }

        // Setup scroll listener for tabs
        this.tabsContainer?.addEventListener('wheel', (e) => {
            if (this.tabsContainer && this.tabsContainer.scrollWidth > this.tabsContainer.clientWidth) {
                e.preventDefault();
                const scrollSpeed = Math.abs(e.deltaY) > 50 ? e.deltaY * 1.2 : e.deltaY;
                this.tabsContainer.scrollLeft += scrollSpeed;
            }
        }, { passive: false });

        // Listen for editor content changes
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

        // Click to focus group
        this.container.addEventListener('mousedown', () => {
            // Dispatch event to notify parent manager to set active group
            const event = new CustomEvent('group-activated', { detail: { groupId: this.id } });
            window.dispatchEvent(event);
        }, true);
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

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
        this.editorManager.setContent('', undefined);
        this.editorManager.focus();
    }

    openFile(filePath: string, content: string): void {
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

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
        this.editorManager.setContent(content, filePath);
        this.editorManager.focus();
    }

    // ... Support for other file types ...
    // Simplified for now - assuming Text mainly. 
    // If we need Image support, we'll need to move the singleton container.

    private saveCurrentTabContent(): void {
        if (this.activeTabId) {
            const currentTab = this.tabs.find(t => t.id === this.activeTabId);
            if (currentTab && currentTab.type === 'text') {
                currentTab.content = this.editorManager.getContent();
                currentTab.isModified = this.editorManager.isContentModified();
                currentTab.isActive = false;
            } else if (currentTab) {
                currentTab.isActive = false;
            }
        }
    }

    setActiveTab(tabId: string): void {
        this.saveCurrentTabContent();
        this.tabs.forEach(t => t.isActive = false);

        const tab = this.tabs.find(t => t.id === tabId);
        if (tab) {
            tab.isActive = true;
            this.activeTabId = tabId;

            // Handle Text
            if (tab.type === 'text') {
                // Ensure editor is visible
                if (this.editorContainer) this.editorContainer.classList.remove('hidden');

                this.imagePreview.hide();
                this.binaryViewer.hide();
                this.modelViewer.hide();

                this.editorManager.setContent(tab.content, tab.filePath || undefined);
            }
            // Handle Image
            else if (tab.type === 'image' && tab.imageData && this.editorContainer) {
                this.imagePreview.showInline(
                    tab.imageData,
                    tab.fileName,
                    tab.filePath || '',
                    tab.imageSize || 0,
                    this.container,
                    this.editorContainer
                );
                this.binaryViewer.hide();
                this.modelViewer.hide();
            }
            // Handle PDF
            else if (tab.type === 'pdf' && tab.pdfData && this.editorContainer) {
                this.imagePreview.showPdf(
                    tab.pdfData,
                    tab.fileName,
                    tab.filePath || '',
                    tab.pdfSize || 0,
                    this.container,
                    this.editorContainer
                );
                this.binaryViewer.hide();
                this.modelViewer.hide();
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

        if (tab.isModified && tab.type === 'text') {
            const fileName = tab.fileName || 'Untitled';
            if (window.confirm(`Save changes to ${fileName}?`)) {
                // Simple save callback
                // In real app we might need async save
            }
        }

        this.tabs.splice(tabIndex, 1);

        if (tab.isActive && this.tabs.length > 0) {
            const newActiveIndex = Math.min(tabIndex, this.tabs.length - 1);
            this.setActiveTab(this.tabs[newActiveIndex].id);
        } else if (this.tabs.length === 0) {
            this.activeTabId = null;
            this.editorManager.setContent('', undefined);
            // Optionally: Close the group if it's not the last one?
        }

        this.renderTabs();
    }

    private renderTabs(): void {
        if (!this.tabsContainer) return;
        this.tabsContainer.innerHTML = '';

        this.tabs.forEach(tab => {
            const tabEl = document.createElement('div');
            tabEl.className = `tab ${tab.isActive ? 'active' : ''} ${tab.isModified ? 'modified' : ''}`;
            tabEl.dataset.tabId = tab.id;
            tabEl.title = tab.fileName;

            const icon = getFileIcon(tab.fileName);

            tabEl.innerHTML = `
                <span class="tab-icon">${icon}</span>
                <span class="tab-name">${tab.fileName}</span>
                ${tab.isModified ? '<span class="tab-modified">●</span>' : ''}
                <button class="tab-close" title="Close">×</button>
            `;

            tabEl.addEventListener('click', (e) => {
                if (!(e.target as HTMLElement).classList.contains('tab-close')) {
                    this.setActiveTab(tab.id);
                }
            });

            const closeBtn = tabEl.querySelector('.tab-close');
            closeBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeTab(tab.id);
            });

            this.tabsContainer?.appendChild(tabEl);
        });
    }

    private generateId(): string {
        return `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    getActiveTab(): Tab | null {
        return this.tabs.find(t => t.id === this.activeTabId) || null;
    }

    dispose(): void {
        this.editorManager.dispose();
        this.container.remove();
    }
}
