
import * as monaco from 'monaco-editor';
import { EditorManager } from './editor';
import { SettingsManager } from '../core/settings';
import { StatusBar } from './status-bar';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { AudioViewer } from './audio-viewer';
import { MarkdownPreview } from './markdown-preview';
import { MultiSelectManager } from './multi-select-manager';
import { getFileIcon } from '../utils/file-icons';
import { DiscordRPC } from '../tools/DiscordRPC';

export interface Tab {
    id: string;
    filePath: string | null;
    fileName: string;
    content: string;
    isModified: boolean;
    isActive: boolean;
    type: 'text' | 'image' | 'pdf' | 'binary' | 'model3d' | 'audio' | 'markdown';
    imageData?: string;
    imageSize?: number;
    pdfData?: ArrayBuffer;
    pdfSize?: number;
    binaryData?: ArrayBuffer;
    binarySize?: number;
    modelData?: ArrayBuffer;
    modelSize?: number;
    audioData?: ArrayBuffer;
    audioSize?: number;
    viewMode?: 'preview' | 'code'; // For Markdown
}

export class EditorGroup {
    public id: string;
    public container: HTMLElement;
    public editorManager: EditorManager;
    public tabs: Tab[] = [];
    private activeTabId: string | null = null;
    private settingsManager: SettingsManager;
    private statusBar: StatusBar;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;

    private audioViewer: AudioViewer;
    private markdownPreview: MarkdownPreview;
    private multiSelectManager: MultiSelectManager;
    private markdownCodeHeader: HTMLElement | null = null;
    private tabsContainer: HTMLElement | null = null;
    private editorContainer: HTMLElement | null = null;
    private untitledCounter: number = 1;
    // Event handlers stored for cleanup
    private wheelHandler: ((e: WheelEvent) => void) | null = null;
    private mousedownHandler: (() => void) | null = null;
    private changeUnsubscribe: (() => void) | null = null;
    private markdownEditHandler: EventListener | null = null;
    private markdownToggleHandler: EventListener | null = null;

    constructor(
        id: string,
        container: HTMLElement,
        settingsManager: SettingsManager,
        statusBar: StatusBar,
        imagePreview: ImagePreview,
        binaryViewer: BinaryViewer,
        modelViewer: ModelViewer,

        audioViewer: AudioViewer,
        markdownPreview: MarkdownPreview,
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
        this.audioViewer = audioViewer;
        this.markdownPreview = markdownPreview;

        // Initialize multi-select manager
        this.multiSelectManager = new MultiSelectManager();
        this.multiSelectManager.init(id);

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

        // Setup scroll listener for tabs (store handler for cleanup)
        // Setup scroll listener for tabs (store handler for cleanup)
        this.wheelHandler = (e: WheelEvent) => {
            if (this.tabsContainer) {
                // If we have horizontal overflow (or just want to be safe), map vertical scroll to horizontal
                // We check if it's scrollable or simply force it if user is interacting
                const maxScrollLeft = this.tabsContainer.scrollWidth - this.tabsContainer.clientWidth;

                if (maxScrollLeft > 0) {
                    // Prevent default vertical page scroll ONLY if we can scroll the tabs
                    e.preventDefault();

                    // Map vertical (deltaY) to horizontal, and include native horizontal (deltaX)
                    // Increase sensitivity slightly (1.5x)
                    const scrollAmount = (e.deltaY + e.deltaX) * 0.8;
                    this.tabsContainer.scrollLeft += scrollAmount;
                }
            }
        };
        this.tabsContainer?.addEventListener('wheel', this.wheelHandler, { passive: false });

        // Listen for editor content changes (store unsubscribe for cleanup)
        this.changeUnsubscribe = this.editorManager.onChange((_content, isModified) => {
            if (this.activeTabId) {
                const tab = this.tabs.find(t => t.id === this.activeTabId);
                if (tab && tab.type === 'text') {
                    tab.isModified = isModified;
                    tab.content = this.editorManager.getContent();
                    this.renderTabs();
                }
            }
        });

        // Click to focus group (store handler for cleanup)
        this.mousedownHandler = () => {
            // Dispatch event to notify parent manager to set active group
            const event = new CustomEvent('group-activated', { detail: { groupId: this.id } });
            window.dispatchEvent(event);
        };
        this.container.addEventListener('mousedown', this.mousedownHandler, true);

        // Listen for markdown edit requests
        this.markdownEditHandler = ((e: CustomEvent) => {
            if (this.activeTabId) {
                const tab = this.tabs.find(t => t.id === this.activeTabId);
                if (tab && tab.filePath === e.detail.path) {
                    this.toggleMarkdownView(tab, 'code');
                }
            }
        }) as EventListener;
        window.addEventListener('markdown-edit', this.markdownEditHandler);

        // Listen for markdown toggle requests (e.g. keybinding or UI)
        this.markdownToggleHandler = ((e: CustomEvent) => {
            if (this.activeTabId) {
                const tab = this.tabs.find(t => t.id === this.activeTabId);
                // Only toggle if it's the active tab's file or generic toggle for active tab
                if (tab && tab.type === 'markdown') {
                    const newMode = tab.viewMode === 'preview' ? 'code' : 'preview';
                    this.toggleMarkdownView(tab, newMode);
                }
            }
        }) as EventListener;
        window.addEventListener('markdown-toggle-view', this.markdownToggleHandler);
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

    toggleMarkdownView(tab: Tab, mode: 'preview' | 'code'): void {
        // Safe Switching Logic:
        // 1. If we are currently in 'code' mode, we MUST save the editor content to tab.content.
        if (tab.viewMode === 'code') {
            this.saveCurrentTabContent();
        }

        // 2. We are about to call setActiveTab, which triggers saveCurrentTabContent.
        // If we are switching TO 'code', saveCurrentTabContent will see the new 'code' mode
        // and try to save the (empty) editor content, overwriting our data.
        // To prevent this, we temporarily clear activeTabId so saveCurrentTabContent skips.
        if (this.activeTabId === tab.id) {
            this.activeTabId = null;
        }

        tab.viewMode = mode;
        this.setActiveTab(tab.id);
        this.notifyTabChange(tab);
    }

    private notifyTabChange(tab: Tab): void {
        const event = new CustomEvent('editor-tab-changed', {
            detail: {
                type: tab.type,
                viewMode: tab.viewMode,
                fileName: tab.fileName
            }
        });
        window.dispatchEvent(event);
    }

    openFile(filePath: string, content: string): void {
        const existingTab = this.tabs.find(t => t.filePath === filePath);
        if (existingTab) {
            this.setActiveTab(existingTab.id);
            return;
        }

        const id = this.generateId();
        const fileName = filePath.split(/[/\\]/).pop() || filePath;

        // Detect Markdown files automatically
        const isMarkdown = MarkdownPreview.isMarkdownFile(fileName);



        const tab: Tab = {
            id,
            filePath,
            fileName,
            content,
            isModified: false,
            isActive: true,
            type: isMarkdown ? 'markdown' : 'text',
            viewMode: isMarkdown ? 'preview' : undefined
        };



        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);

        // Only set editor content if it's text (Markdown uses preview)
        // Actually setActiveTab handles this: if markdown, it shows preview. 
        // If we want to support switching to edit mode, we might need content in editor too?
        // setActiveTab for 'markdown' does NOT call editorManager.setContent. 
        // EditorGroup acts as the "Controller". 
        // If it is markdown, setActiveTab calls markdownPreview.showInline.
        // If it is text, setActiveTab calls editorManager.setContent.

        // However, we call editorManager.setContent and focus here for text.
        if (!isMarkdown) {
            this.editorManager.setContent(content, filePath);
            this.editorManager.focus();
        } else {
            // Markdown content is handled by setActiveTab -> markdownPreview.showInline
        }
    }

    openImageFile(filePath: string, imageData: string, imageSize: number): void {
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
            imageData,
            imageSize,
            isModified: false,
            isActive: true,
            type: 'image'
        };

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
    }

    openPdfFile(filePath: string, pdfData: ArrayBuffer, pdfSize: number): void {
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
            pdfData,
            pdfSize,
            isModified: false,
            isActive: true,
            type: 'pdf'
        };

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
    }

    openBinaryFile(filePath: string, binaryData: ArrayBuffer, binarySize: number): void {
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
            binaryData,
            binarySize,
            isModified: false,
            isActive: true,
            type: 'binary'
        };

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
    }

    openModelFile(filePath: string, modelData: ArrayBuffer, modelSize: number): void {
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
            modelData,
            modelSize,
            isModified: false,
            isActive: true,
            type: 'model3d'
        };

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
    }

    openAudioFile(filePath: string, audioData: ArrayBuffer, audioSize: number): void {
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
            audioData,
            audioSize,
            isModified: false,
            isActive: true,
            type: 'audio'
        };

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
    }

    openMarkdownFile(filePath: string, content: string): void {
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
            type: 'markdown'
        };

        this.saveCurrentTabContent();
        this.tabs.push(tab);
        this.setActiveTab(id);
    }

    // ... Support for other file types ...
    // Simplified for now - assuming Text mainly. 
    // If we need Image support, we'll need to move the singleton container.

    private saveCurrentTabContent(): void {
        if (this.activeTabId) {
            const currentTab = this.tabs.find(t => t.id === this.activeTabId);
            if (currentTab && (currentTab.type === 'text' || (currentTab.type === 'markdown' && currentTab.viewMode === 'code'))) {
                currentTab.content = this.editorManager.getContent();
                currentTab.isModified = this.editorManager.isContentModified();
                currentTab.isActive = false;
            } else if (currentTab) {
                currentTab.isActive = false;
            }
        }
    }

    setActiveTab(tabId: string): void {
        document.getElementById('welcome-screen')?.classList.add('hidden');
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
                this.audioViewer.hide();
                this.markdownPreview.hide();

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
                this.audioViewer.hide();
                this.markdownPreview.hide();
                this.editorManager.toggleGoLive(false);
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
                this.audioViewer.hide();
                this.editorManager.toggleGoLive(false);
            }
            // Handle Binary
            else if (tab.type === 'binary' && tab.binaryData && this.editorContainer) {
                this.binaryViewer.showBinary(
                    tab.binaryData,
                    tab.fileName,
                    tab.filePath || '',
                    tab.binarySize || 0,
                    this.container,
                    this.editorContainer
                );
                this.imagePreview.hide();
                this.modelViewer.hide();
                this.audioViewer.hide();
                this.editorManager.toggleGoLive(false);
            }
            // Handle 3D Model
            else if (tab.type === 'model3d' && tab.modelData && this.editorContainer) {
                this.modelViewer.showModel(
                    tab.modelData,
                    tab.fileName,
                    tab.filePath || '',
                    tab.modelSize || 0,
                    this.container,
                    this.editorContainer
                );
                this.imagePreview.hide();
                this.binaryViewer.hide();
                this.audioViewer.hide();
                this.editorManager.toggleGoLive(false);
            }
            // Handle Audio
            else if (tab.type === 'audio' && tab.audioData && this.editorContainer) {
                try {
                    this.audioViewer.showAudio(
                        tab.audioData,
                        tab.fileName,
                        tab.filePath || '',
                        tab.audioSize || 0,
                        this.container,
                        this.editorContainer
                    );
                    this.imagePreview.hide();
                    this.binaryViewer.hide();
                    this.modelViewer.hide();
                    this.editorManager.toggleGoLive(false);
                } catch (error) {
                    console.error('Failed to show audio viewer:', error);
                    // Fall back to showing error in editor
                    if (this.editorContainer) this.editorContainer.classList.remove('hidden');
                    this.editorManager.setContent(`Error loading audio file: ${error}`, undefined);
                }
            }
            // Handle Markdown
            else if (tab.type === 'markdown' && this.editorContainer) {
                if (tab.viewMode === 'code') {
                    // Show Editor
                    if (this.editorContainer) this.editorContainer.classList.remove('hidden');
                    this.markdownPreview.hide();
                    this.imagePreview.hide();
                    this.binaryViewer.hide();
                    this.modelViewer.hide();
                    this.audioViewer.hide();

                    this.editorManager.setContent(tab.content, tab.filePath || undefined);

                    // Show Markdown Code Header
                    this.ensureMarkdownCodeHeader();
                    if (this.markdownCodeHeader) {
                        this.markdownCodeHeader.style.display = 'flex';
                        const nameEl = this.markdownCodeHeader.querySelector('.markdown-preview-name');
                        if (nameEl) nameEl.textContent = tab.fileName + ' (Source)';
                    }
                } else {
                    // Show Preview
                    this.markdownPreview.showInline(
                        tab.content,
                        tab.fileName,
                        tab.filePath || '',
                        this.container,
                        this.editorContainer
                    );
                    this.imagePreview.hide();
                    this.binaryViewer.hide();
                    this.modelViewer.hide();
                    this.audioViewer.hide();
                    // Hide header in preview mode
                    if (this.markdownCodeHeader) this.markdownCodeHeader.style.display = 'none';
                }
            }

            // Update Discord activity for the active tab
            const discordRpc = DiscordRPC.getInstance();
            let workspaceName = 'No Workspace';
            const globalWorkspace = (window as any).currentWorkspacePath;
            if (globalWorkspace) {
                workspaceName = globalWorkspace.split(/[/\\]/).pop() || 'No Workspace';
            } else if (tab.filePath) {
                const parts = tab.filePath.split(/[/\\]/);
                const srcIndex = parts.indexOf('src');
                if (srcIndex > 0) {
                    workspaceName = parts[srcIndex - 1];
                } else if (parts.length > 1) {
                    workspaceName = parts[parts.length - 2];
                }
            }
            discordRpc.updateActivity(tab.fileName, undefined, workspaceName);

            this.renderTabs();
            this.notifyTabChange(tab);
        }
    }

    private ensureMarkdownCodeHeader(): void {
        if (this.markdownCodeHeader) return;

        // Create header reusing markdown-preview.css classes
        const header = document.createElement('div');
        header.className = 'markdown-preview-header';
        header.style.display = 'none'; // Hidden by default
        header.style.borderBottom = '1px solid var(--border-color)';
        header.innerHTML = `
            <div class="markdown-preview-title">
                <span class="material-icons preview-icon">code</span>
                <span class="markdown-preview-name">Source</span>
            </div>
            <div class="markdown-preview-controls">
                 <button class="markdown-preview-btn" id="md-code-preview-btn" title="Switch to Preview">
                    <span class="material-icons">visibility</span>
                </button>
            </div>
        `;

        const btn = header.querySelector('#md-code-preview-btn');
        btn?.addEventListener('click', () => {
            if (this.activeTabId) {
                const tab = this.tabs.find(t => t.id === this.activeTabId);
                if (tab && tab.type === 'markdown') {
                    this.toggleMarkdownView(tab, 'preview');
                }
            }
        });

        // Insert before editor container
        if (this.editorContainer && this.container) {
            this.container.insertBefore(header, this.editorContainer);
            this.markdownCodeHeader = header;
        }
    }

    async saveCurrentTab(): Promise<void> {
        const tab = this.tabs.find(t => t.id === this.activeTabId);
        if (!tab) return;

        if (tab.type === 'text' || (tab.type === 'markdown' && tab.viewMode === 'code')) {
            tab.content = this.editorManager.getContent();
        }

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

        // Clear binary data to prevent memory leaks
        tab.imageData = undefined;
        tab.pdfData = undefined;
        tab.binaryData = undefined;
        tab.modelData = undefined;
        tab.audioData = undefined;
        tab.content = '';

        this.tabs.splice(tabIndex, 1);

        if (tab.isActive && this.tabs.length > 0) {
            const newActiveIndex = Math.min(tabIndex, this.tabs.length - 1);
            this.setActiveTab(this.tabs[newActiveIndex].id);
        } else if (this.tabs.length === 0) {
            this.activeTabId = null;
            this.editorManager.setContent('', undefined);
            
            // Set Discord RPC to Idle
            DiscordRPC.getInstance().updateActivity('');

            // Notify SplitViewManager that this group is empty so it can be closed
            window.dispatchEvent(new CustomEvent('editor-group-empty', {
                detail: { groupId: this.id }
            }));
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

            // Enable drag-and-drop for this tab
            if ((window as any).splitViewDragDropManager) {
                (window as any).splitViewDragDropManager.enableTabDragging(
                    tabEl,
                    tab.id,
                    this.id
                );
            }

            // Enable multi-select for this tab
            this.multiSelectManager.enableMultiSelect(tabEl, tab.id);

            this.tabsContainer?.appendChild(tabEl);
        });
    }

    private generateId(): string {
        return `tab-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
    }

    getActiveTab(): Tab | null {
        return this.tabs.find(t => t.id === this.activeTabId) || null;
    }

    dispose(): void {
        // Remove event listeners to prevent memory leaks
        if (this.wheelHandler && this.tabsContainer) {
            this.tabsContainer.removeEventListener('wheel', this.wheelHandler);
            this.wheelHandler = null;
        }
        if (this.mousedownHandler) {
            this.container.removeEventListener('mousedown', this.mousedownHandler, true);
            this.mousedownHandler = null;
        }
        if (this.changeUnsubscribe) {
            this.changeUnsubscribe();
            this.changeUnsubscribe = null;
        }
        if (this.markdownEditHandler) {
            window.removeEventListener('markdown-edit', this.markdownEditHandler);
            this.markdownEditHandler = null;
        }
        if (this.markdownToggleHandler) {
            window.removeEventListener('markdown-toggle-view', this.markdownToggleHandler);
            this.markdownToggleHandler = null;
        }

        // Clear all tab data
        this.tabs.forEach(tab => {
            tab.imageData = undefined;
            tab.pdfData = undefined;
            tab.binaryData = undefined;
            tab.modelData = undefined;
            tab.audioData = undefined;
            tab.content = '';
        });
        this.tabs = [];

        this.editorManager.dispose();
        this.container.remove();
    }
}
