// Split View Manager - Manages editor group splits with resizable panels
// POLISHED VERSION with proper cleanup, conflict prevention, and production improvements

import { EditorGroup } from './editor-group';
import { SettingsManager } from '../core/settings';
import { StatusBar } from './status-bar';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { AudioViewer } from './audio-viewer';
import { MarkdownPreview } from './markdown-preview';
import { TabDragDropManager } from './tab-drag-drop';

interface SplitPanel {
    id: string;
    element: HTMLElement;
    group: EditorGroup;
    parent?: SplitContainer;
}

interface SplitContainer {
    id: string;
    element: HTMLElement;
    direction: 'horizontal' | 'vertical';
    children: (SplitPanel | SplitContainer)[];
    parent?: SplitContainer;
}

export class SplitViewManager {
    private rootContainer: HTMLElement;
    private splitTree: SplitContainer | SplitPanel | null = null;
    private activePanel: SplitPanel | null = null;
    private panels: Map<string, SplitPanel> = new Map();

    // Dependencies
    private settingsManager: SettingsManager;
    private statusBar: StatusBar;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;
    private audioViewer: AudioViewer;
    private markdownPreview: MarkdownPreview;

    private nextPanelId = 1;

    // Event handler cleanup - IMPORTANT for preventing memory leaks
    private keyboardHandler: ((e: KeyboardEvent) => void) | null = null;
    private resizeHandler: (() => void) | null = null;
    private emptyGroupHandler: ((e: Event) => void) | null = null;
    private dragDropManager: TabDragDropManager;

    constructor(
        rootContainer: HTMLElement,
        settingsManager: SettingsManager,
        statusBar: StatusBar,
        imagePreview: ImagePreview,
        binaryViewer: BinaryViewer,
        modelViewer: ModelViewer,
        audioViewer: AudioViewer,
        markdownPreview: MarkdownPreview
    ) {
        this.rootContainer = rootContainer;
        this.settingsManager = settingsManager;
        this.statusBar = statusBar;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;
        this.audioViewer = audioViewer;
        this.markdownPreview = markdownPreview;
        this.dragDropManager = new TabDragDropManager();

        // Make drag-drop manager globally accessible
        (window as any).splitViewDragDropManager = this.dragDropManager;
    }

    async init(existingTabsContainer: HTMLElement, existingEditorContainer: HTMLElement, existingEditorManager: any): Promise<void> {
        // Create initial panel with existing editor
        const initialPanel = this.createPanel(existingTabsContainer, existingEditorContainer, existingEditorManager);
        this.splitTree = initialPanel;
        this.activePanel = initialPanel;
        this.panels.set(initialPanel.id, initialPanel);

        // Add the panel to the root container
        this.rootContainer.appendChild(initialPanel.element);

        // Add focus indicator class
        this.updateActivePanelUI();

        // Setup global event listeners
        this.setupEventListeners();

        // Setup window resize handler for Monaco
        this.setupResizeHandler();
    }

    private createPanel(
        existingTabsContainer?: HTMLElement,
        existingEditorContainer?: HTMLElement,
        existingEditorManager?: any
    ): SplitPanel {
        const panelId = `panel-${this.nextPanelId++}`;

        // Create panel container
        const panelElement = document.createElement('div');
        panelElement.className = 'split-panel';
        panelElement.dataset.panelId = panelId;

        // Create group container
        const groupContainer = document.createElement('div');
        groupContainer.className = 'split-panel-content';
        panelElement.appendChild(groupContainer);

        // Create or reuse editor group
        const group = new EditorGroup(
            `group-${panelId}`,
            groupContainer,
            this.settingsManager,
            this.statusBar,
            this.imagePreview,
            this.binaryViewer,
            this.modelViewer,
            this.audioViewer,
            this.markdownPreview,
            existingTabsContainer && existingEditorContainer && existingEditorManager
                ? {
                    tabsContainer: existingTabsContainer,
                    editorContainer: existingEditorContainer,
                    editorManager: existingEditorManager
                }
                : undefined
        );

        group.init();

        // Add close split button to tabs container (only show when multiple panels exist)
        const tabsContainer = existingTabsContainer || groupContainer.querySelector('.tabs-container');
        if (tabsContainer) {
            const closeBtn = document.createElement('button');
            closeBtn.className = 'close-split-btn';
            closeBtn.title = 'Close Split (Ctrl+Shift+W)';
            closeBtn.innerHTML = '<span class="material-icons">close</span>';
            closeBtn.style.display = 'none'; // Hidden by default
            closeBtn.dataset.panelId = panelId;

            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closePanel(panelId);
            });

            tabsContainer.appendChild(closeBtn);

            // Store reference for later updates
            (panelElement as any)._closeSplitBtn = closeBtn;
        }

        const panel: SplitPanel = {
            id: panelId,
            element: panelElement,
            group: group
        };

        // Add click handler to set active panel
        panelElement.addEventListener('mousedown', () => {
            this.setActivePanel(panel);
        });

        // Enable drag-drop zones for this panel
        this.dragDropManager.enablePanelDropZone(panelElement, panelId, (dropData) => {
            this.handleTabDrop(dropData);
        });

        return panel;
    }

    private splitPanel(panelId: string, direction: 'horizontal' | 'vertical'): void {
        const panel = this.panels.get(panelId);
        if (!panel) return;

        // Create new panel
        const newPanel = this.createPanel();
        this.panels.set(newPanel.id, newPanel);

        // Create new split container
        const container: SplitContainer = {
            id: `container-${Date.now()}`,
            element: document.createElement('div'),
            direction: direction,
            children: [panel, newPanel],
            parent: panel.parent
        };

        container.element.className = `split-container split-${direction}`;

        // Create resizer
        const resizer = document.createElement('div');
        resizer.className = `split-resizer split-resizer-${direction}`;

        // If this panel is the root
        if (this.splitTree === panel) {
            this.splitTree = container;
            this.rootContainer.innerHTML = '';
            this.rootContainer.appendChild(container.element);
        } else if (panel.parent) {
            // Replace panel with container in parent
            const parentContainer = panel.parent;
            const index = parentContainer.children.indexOf(panel);
            if (index !== -1) {
                parentContainer.children[index] = container;
                const parentElement = parentContainer.element;
                const oldElement = panel.element;
                parentElement.replaceChild(container.element, oldElement);
            }
        }

        // Add elements to container
        container.element.appendChild(panel.element);
        container.element.appendChild(resizer);
        container.element.appendChild(newPanel.element);

        // Update parent references
        panel.parent = container;
        newPanel.parent = container;

        // Setup resizer
        this.setupResizer(resizer, panel.element, newPanel.element, direction);

        // Set new panel as active
        this.setActivePanel(newPanel);

        // Create a new empty tab in the new panel
        newPanel.group.createNewTab();

        // Trigger resize event for Monaco editors
        this.triggerResize();

        // Update close button visibility
        this.updateCloseButtons();
    }

    private updateCloseButtons(): void {
        // Show close buttons only when there are multiple panels
        const showCloseButtons = this.panels.size > 1;

        this.panels.forEach(panel => {
            const closeBtn = (panel.element as any)._closeSplitBtn;
            if (closeBtn) {
                closeBtn.style.display = showCloseButtons ? 'flex' : 'none';
            }
        });
    }

    private handleTabDrop(dropData: any): void {
        const { tabId, sourceGroupId, targetGroupId, dropZone } = dropData;

        if (!tabId || !sourceGroupId || !targetGroupId || !dropZone) return;

        const sourcePanel = this.findPanelByGroupId(sourceGroupId);
        const targetPanel = this.findPanelByGroupId(targetGroupId);

        if (!sourcePanel || !targetPanel) return;

        // Get the tab data from source group
        const sourceGroup = sourcePanel.group;
        const tab = (sourceGroup as any).tabs?.find((t: any) => t.id === tabId);

        if (!tab) return;

        if (dropZone === 'center') {
            // Move tab to target panel (same panel or different)
            if (sourceGroupId !== targetGroupId) {
                // Remove from source
                sourceGroup.closeTab(tabId);

                // Add to target
                this.addTabToGroup(targetPanel.group, tab);
            }
        } else {
            // Create a split in the specified direction
            const direction = (dropZone === 'left' || dropZone === 'right') ? 'vertical' : 'horizontal';

            // Split the target panel
            this.splitPanel(targetPanel.id, direction);

            // Get the newlycreated panel
            const newPanel = Array.from(this.panels.values()).pop();

            if (newPanel && sourceGroupId !== targetGroupId) {
                // Remove from source
                sourceGroup.closeTab(tabId);

                // Add to the new panel
                this.addTabToGroup(newPanel.group, tab);
            } else if (newPanel) {
                // Same group, just move to new split
                sourceGroup.closeTab(tabId);
                this.addTabToGroup(newPanel.group, tab);
            }
        }
    }

    private findPanelByGroupId(groupId: string): SplitPanel | undefined {
        for (const panel of this.panels.values()) {
            if (panel.group.id === groupId) {
                return panel;
            }
        }
        return undefined;
    }

    private addTabToGroup(group: EditorGroup, tab: any): void {
        // Re-create the tab in the target group based on type
        if (tab.type === 'text' || tab.type === 'markdown') {
            group.openFile(tab.filePath || '', tab.content || '');
        } else if (tab.type === 'image' && tab.imageData) {
            group.openImageFile(tab.filePath || '', tab.imageData, tab.imageSize || 0);
        } else if (tab.type === 'pdf' && tab.pdfData) {
            group.openPdfFile(tab.filePath || '', tab.pdfData, tab.pdfSize || 0);
        } else if (tab.type === 'binary' && tab.binaryData) {
            group.openBinaryFile(tab.filePath || '', tab.binaryData, tab.binarySize || 0);
        } else if (tab.type === 'model3d' && tab.modelData) {
            group.openModelFile(tab.filePath || '', tab.modelData, tab.modelSize || 0);
        } else if (tab.type === 'audio' && tab.audioData) {
            group.openAudioFile(tab.filePath || '', tab.audioData, tab.audioSize || 0);
        }
    }

    private setupResizer(
        resizer: HTMLElement,
        firstPanel: HTMLElement,
        secondPanel: HTMLElement,
        direction: 'horizontal' | 'vertical'
    ): void {
        let isResizing = false;
        let startPos = 0;
        let startSize = 0;

        const onMouseDown = (e: MouseEvent) => {
            isResizing = true;
            startPos = direction === 'vertical' ? e.clientX : e.clientY;
            const rect = firstPanel.getBoundingClientRect();
            startSize = direction === 'vertical' ? rect.width : rect.height;

            document.body.style.cursor = direction === 'vertical' ? 'col-resize' : 'row-resize';
            document.body.style.userSelect = 'none';
            document.body.classList.add(direction === 'vertical' ? 'resizing-split' : 'resizing-split-horizontal');

            e.preventDefault();
        };

        const onMouseMove = (e: MouseEvent) => {
            if (!isResizing) return;

            const currentPos = direction === 'vertical' ? e.clientX : e.clientY;
            const delta = currentPos - startPos;
            const newSize = startSize + delta;

            const parent = firstPanel.parentElement;
            if (!parent) return;

            const parentRect = parent.getBoundingClientRect();
            const parentSize = direction === 'vertical' ? parentRect.width : parentRect.height;
            const percentage = (newSize / parentSize) * 100;

            // Clamp between 10% and 90%
            const clampedPercentage = Math.max(10, Math.min(90, percentage));

            if (direction === 'vertical') {
                firstPanel.style.width = `${clampedPercentage}%`;
                secondPanel.style.width = `${100 - clampedPercentage}%`;
            } else {
                firstPanel.style.height = `${clampedPercentage}%`;
                secondPanel.style.height = `${100 - clampedPercentage}%`;
            }

            // Trigger Monaco editor resize
            this.triggerResize();
        };

        const onMouseUp = () => {
            if (!isResizing) return;
            isResizing = false;
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            document.body.classList.remove('resizing-split', 'resizing-split-horizontal');
        };

        resizer.addEventListener('mousedown', onMouseDown);
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);

        // Store cleanup function for proper memory management
        (resizer as any)._cleanup = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };
    }

    private closePanel(panelId: string): void {
        const panel = this.panels.get(panelId);
        if (!panel || this.panels.size === 1) {
            console.warn('Cannot close the last panel');
            return;
        }

        const parent = panel.parent;
        if (!parent) return;

        // Find sibling
        const siblings = parent.children.filter(child => child !== panel);
        if (siblings.length !== 1) return;

        const sibling = siblings[0];

        // If parent is root
        if (this.splitTree === parent) {
            this.splitTree = sibling;
            this.rootContainer.innerHTML = '';

            if ('element' in sibling) {
                this.rootContainer.appendChild(sibling.element);
                sibling.parent = undefined;
            }
        } else if (parent.parent) {
            // Replace parent with sibling in grandparent
            const grandparent = parent.parent;
            const index = grandparent.children.indexOf(parent);
            if (index !== -1) {
                grandparent.children[index] = sibling;
                parent.element.replaceWith(sibling.element);
                sibling.parent = grandparent;
            }
        }

        // Cleanup panel resources properly
        this.cleanupPanel(panel);

        // Set sibling as active if the closed panel was active
        if (this.activePanel === panel && 'id' in sibling) {
            this.setActivePanel(sibling as SplitPanel);
        }

        // Trigger resize
        this.triggerResize();

        // Update close button visibility
        this.updateCloseButtons();
    }

    private cleanupPanel(panel: SplitPanel): void {
        // Dispose editor group (this cleans up Monaco, event listeners, etc.)
        panel.group.dispose();

        // Remove from panels map
        this.panels.delete(panel.id);

        // Cleanup resizer event listeners if they exist
        const resizerElement = panel.element.parentElement?.querySelector('.split-resizer');
        if (resizerElement && (resizerElement as any)._cleanup) {
            (resizerElement as any)._cleanup();
        }

        // Remove DOM element
        panel.element.remove();
    }

    private setActivePanel(panel: SplitPanel): void {
        if (this.activePanel === panel) return;

        // Remove active class from old panel
        if (this.activePanel) {
            this.activePanel.element.classList.remove('split-panel-active');
        }

        // Add active class to new panel
        this.activePanel = panel;
        panel.element.classList.add('split-panel-active');

        // Focus the editor in the active panel
        try {
            panel.group.editorManager.focus();
        } catch (err) {
            // Silent fail if editor isn't ready
        }

        // Dispatch event
        window.dispatchEvent(new CustomEvent('split-panel-activated', {
            detail: { panelId: panel.id, groupId: panel.group.id }
        }));
    }

    private updateActivePanelUI(): void {
        this.panels.forEach(panel => {
            panel.element.classList.toggle('split-panel-active', panel === this.activePanel);
        });
    }

    private setupEventListeners(): void {
        // Keyboard shortcuts with conflict prevention
        this.keyboardHandler = (e: KeyboardEvent) => {
            // Don't trigger if user is typing in an input/textarea (except Monaco editor)
            const target = e.target as HTMLElement;
            const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
            const isMonacoEditor = target.closest('.monaco-editor') !== null;

            // Allow shortcuts only in Monaco editor or when not in an input
            if (isInput && !isMonacoEditor) return;

            // Alt+\ for split right
            if (e.altKey && e.key === '\\' && !e.shiftKey && !e.ctrlKey) {
                e.preventDefault();
                if (this.activePanel) {
                    this.splitPanel(this.activePanel.id, 'vertical');
                }
            }

            // Alt+Shift+\ for split down
            if (e.altKey && e.key === '\\' && e.shiftKey && !e.ctrlKey) {
                e.preventDefault();
                if (this.activePanel) {
                    this.splitPanel(this.activePanel.id, 'horizontal');
                }
            }

            // Ctrl+Shift+W to close split (changed from Ctrl+W to avoid closing tabs conflict)
            if (e.ctrlKey && e.shiftKey && e.key === 'W' && this.panels.size > 1) {
                e.preventDefault();
                if (this.activePanel) {
                    this.closePanel(this.activePanel.id);
                }
            }
        };

        document.addEventListener('keydown', this.keyboardHandler);

        // Auto-close panel when empty (group has no tabs)
        this.emptyGroupHandler = (e: Event) => {
            const customEvent = e as CustomEvent;
            const groupId = customEvent.detail?.groupId;
            if (!groupId) return;

            // Find panel with this group
            for (const [panelId, panel] of this.panels.entries()) {
                if (panel.group.id === groupId) {
                    // Only close if it's not the last panel
                    if (this.panels.size > 1) {
                        this.closePanel(panelId);
                    }
                    break;
                }
            }
        };
        window.addEventListener('editor-group-empty', this.emptyGroupHandler);
    }

    private setupResizeHandler(): void {
        // Debounced resize handler to prevent excessive Monaco layout calls
        let resizeTimeout: NodeJS.Timeout;

        this.resizeHandler = () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => {
                // Monaco editors will auto-resize with window resize event
            }, 100);
        };

        window.addEventListener('resize', this.resizeHandler);
    }

    private triggerResize(): void {
        // Trigger Monaco editor layout updates
        window.dispatchEvent(new Event('resize'));

        // Also explicitly resize editors in all panels
        this.panels.forEach(panel => {
            try {
                const editor = (panel.group.editorManager as any).editor;
                if (editor && typeof editor.layout === 'function') {
                    // Small delay to allow DOM to update
                    setTimeout(() => editor.layout(), 10);
                }
            } catch (err) {
                // Silent fail - editor might not be initialized
            }
        });
    }

    // Public API
    getActivePanel(): SplitPanel | null {
        return this.activePanel;
    }

    getActiveGroup(): EditorGroup | null {
        return this.activePanel?.group || null;
    }

    getAllGroups(): EditorGroup[] {
        return Array.from(this.panels.values()).map(panel => panel.group);
    }

    // Public methods for menubar buttons
    splitActiveRight(): void {
        if (this.activePanel) {
            this.splitPanel(this.activePanel.id, 'vertical');
        }
    }

    splitActiveDown(): void {
        if (this.activePanel) {
            this.splitPanel(this.activePanel.id, 'horizontal');
        }
    }

    dispose(): void {
        // Cleanup all panels properly
        this.panels.forEach(panel => this.cleanupPanel(panel));
        this.panels.clear();

        // Remove global event listeners
        if (this.keyboardHandler) {
            document.removeEventListener('keydown', this.keyboardHandler);
            this.keyboardHandler = null;
        }

        if (this.resizeHandler) {
            window.removeEventListener('resize', this.resizeHandler);
            this.resizeHandler = null;
        }

        if (this.emptyGroupHandler) {
            window.removeEventListener('editor-group-empty', this.emptyGroupHandler);
            this.emptyGroupHandler = null;
        }

        // Clear container
        this.rootContainer.innerHTML = '';
        this.splitTree = null;
        this.activePanel = null;
    }
}
