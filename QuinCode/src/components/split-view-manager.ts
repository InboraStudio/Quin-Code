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
import { SplitViewScrollManager } from './split-view-scroll';
import { PanelDragManager, PanelDragData } from './panel-drag-manager';
import { ScreenEdgeZones } from './screen-edge-zones';

export interface SplitPanel {
    id: string;
    element: HTMLElement;
    group: EditorGroup;
    parent?: SplitContainer;
}

export interface SplitContainer {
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
    private scrollManager: SplitViewScrollManager;
    private panelDragManager: PanelDragManager;
    private edgeZones: ScreenEdgeZones;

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
        this.scrollManager = new SplitViewScrollManager();
        this.panelDragManager = new PanelDragManager();
        this.edgeZones = new ScreenEdgeZones();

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

        // Initialize professional scrolling
        this.scrollManager.init('#split-view-container');

        // Initialize screen edge drop zones
        this.edgeZones.init((edge: string, data: any) => {
            this.handleEdgeDrop(edge, data);
        });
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

        // Enable panel dragging
        this.panelDragManager.enablePanelDragging(panel, (data, targetPanelId, zone) => {
            this.handlePanelDrop(data, targetPanelId, zone);
        });

        return panel;
    }

    private getPanelDepth(panel: SplitPanel): number {
        let depth = 0;
        let current: SplitContainer | undefined = panel.parent;
        while (current) {
            depth++;
            current = current.parent;
        }
        return depth;
    }

    private splitPanel(panelId: string, direction: 'horizontal' | 'vertical'): SplitPanel | null {
        const panel = this.panels.get(panelId);
        if (!panel) return null;

        if (this.getPanelDepth(panel) >= 6) {
            console.warn('Maximum split depth reached');
            return null;
        }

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

        return newPanel;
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
        const tab = sourceGroup.tabs?.find((t: any) => t.id === tabId);

        if (!tab) return;

        // Clone tab data to prevent reference issues
        const tabClone = this.cloneTabData(tab);

        if (dropZone === 'center') {
            // Move tab to target panel (same panel or different)
            if (sourceGroupId !== targetGroupId) {
                // Add to target first
                this.addTabToGroup(targetPanel.group, tabClone);

                // Then remove from source
                sourceGroup.closeTab(tabId);
            }
        } else {
            // Create a split in the specified direction
            const direction = (dropZone === 'left' || dropZone === 'right') ? 'vertical' : 'horizontal';

            // Split the target panel and get the new panel
            const newPanel = this.splitPanel(targetPanel.id, direction);

            if (newPanel) {
                // Add to the new panel first
                this.addTabToGroup(newPanel.group, tabClone);

                // Then remove from source
                sourceGroup.closeTab(tabId);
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

    private handlePanelDrop(data: PanelDragData, targetPanelId: string, zone: string): void {
        const sourcePanel = this.panels.get(data.panelId);
        const targetPanel = this.panels.get(targetPanelId);

        if (!sourcePanel || !targetPanel) return;

        // Don't allow dropping on itself
        if (data.panelId === targetPanelId) return;

        if (zone === 'swap') {
            // Swap panels
            this.swapPanels(data.panelId, targetPanelId);
        } else if (zone === 'merge' || zone === 'center') {
            // Merge into target
            this.mergePanels(data.panelId, targetPanelId);
        }
    }

    private handleEdgeDrop(edge: string, data: any): void {
        // Determine which panel to create edge split from
        const targetPanel = this.activePanel || Array.from(this.panels.values())[0];
        if (!targetPanel) return;

        // Determine direction based on edge
        const direction = (edge === 'left' || edge === 'right') ? 'vertical' : 'horizontal';

        // Create the split
        const newPanel = this.splitPanel(targetPanel.id, direction);
        if (!newPanel) return;

        // If data contains tab info, add it
        if (data.tabId && data.sourceGroupId) {
            const sourcePanel = this.findPanelByGroupId(data.sourceGroupId);
            if (sourcePanel) {
                const tab = (sourcePanel.group as any).tabs?.find((t: any) => t.id === data.tabId);
                if (tab) {
                    const tabClone = this.cloneTabData(tab);
                    this.addTabToGroup(newPanel.group, tabClone);
                    sourcePanel.group.closeTab(data.tabId);
                }
            }
        } else if (data.type === 'file') {
            // Handle file from explorer
            // Will be implemented when file explorer integration is added
        }
    }

    private cloneTabData(tab: any): any {
        let clone: any;
        try {
            clone = JSON.parse(JSON.stringify(tab));
        } catch (e) {
            console.warn('Failed to deep clone tab, falling back to shallow copy:', e);
            clone = { ...tab };
        }
        // Restore non-serializable data
        if (tab.imageData) clone.imageData = tab.imageData;
        if (tab.pdfData) clone.pdfData = tab.pdfData;
        if (tab.binaryData) clone.binaryData = tab.binaryData;
        if (tab.modelData) clone.modelData = tab.modelData;
        if (tab.audioData) clone.audioData = tab.audioData;
        return clone;
    }

    private addTabToGroup(group: EditorGroup, tab: any): void {
        try {
            // Re-create the tab in the target group based on type
            if (tab.type === 'text') {
                group.openFile(tab.filePath || 'Untitled', tab.content || '');
            } else if (tab.type === 'markdown') {
                group.openMarkdownFile(tab.filePath || 'Untitled.md', tab.content || '');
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
        } catch (error) {
            console.error('Error adding tab to group:', error);
        }
    }

    // Panel Swap Functionality
    swapPanels(panel1Id: string, panel2Id: string): void {
        const p1 = this.panels.get(panel1Id);
        const p2 = this.panels.get(panel2Id);

        if (!p1 || !p2 || p1.id === p2.id) return;

        // Save tab states
        const p1Tabs = [...(p1.group as any).tabs];
        const p2Tabs = [...(p2.group as any).tabs];

        // Animate swap
        this.animatePanelSwap(p1.element, p2.element);

        // Wait for animation to start, then swap content
        setTimeout(() => {
            // Clear panels
            p1Tabs.forEach(tab => p1.group.closeTab(tab.id));
            p2Tabs.forEach(tab => p2.group.closeTab(tab.id));

            // Swap content
            p2Tabs.forEach(tab => this.addTabToGroup(p1.group, tab));
            p1Tabs.forEach(tab => this.addTabToGroup(p2.group, tab));
        }, 100);
    }

    private animatePanelSwap(el1: HTMLElement, el2: HTMLElement): void {
        const rect1 = el1.getBoundingClientRect();
        const rect2 = el2.getBoundingClientRect();

        // Calculate translation
        const deltaX = rect2.left - rect1.left;
        const deltaY = rect2.top - rect1.top;

        // Apply FLIP animation
        el1.style.setProperty('--swap-x', `${deltaX}px`);
        el1.style.setProperty('--swap-y', `${deltaY}px`);
        el1.classList.add('panel-swapping');

        el2.style.setProperty('--swap-x', `${-deltaX}px`);
        el2.style.setProperty('--swap-y', `${-deltaY}px`);
        el2.classList.add('panel-swapping');

        // Remove class after animation
        setTimeout(() => {
            el1.classList.remove('panel-swapping');
            el2.classList.remove('panel-swapping');
        }, 400);
    }

    // Panel Merge Functionality
    mergePanels(sourcePanelId: string, targetPanelId: string): void {
        const sourcePanel = this.panels.get(sourcePanelId);
        const targetPanel = this.panels.get(targetPanelId);

        if (!sourcePanel || !targetPanel || sourcePanelId === targetPanelId) return;

        // Get all tabs from source
        const tabs = [...(sourcePanel.group as any).tabs];

        // Animate merge
        this.animateMerge(sourcePanel.element, targetPanel.element);

        // Transfer tabs
        setTimeout(() => {
            tabs.forEach(tab => {
                this.addTabToGroup(targetPanel.group, tab);
            });

            // Close source panel
            this.closePanel(sourcePanelId);
        }, 150);
    }

    private animateMerge(source: HTMLElement, target: HTMLElement): void {
        source.classList.add('panel-merging-source');
        target.classList.add('panel-merging-target');

        setTimeout(() => {
            source.classList.remove('panel-merging-source');
            target.classList.remove('panel-merging-target');
        }, 300);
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

            // By setting flex-basis, we override the default flex: 1 1 50% from CSS 
            // and forcefully allocate exact percentages, bypassing CSS conflict.
            firstPanel.style.flex = `0 0 ${clampedPercentage}%`;
            secondPanel.style.flex = `0 0 ${100 - clampedPercentage}%`;
            
            // Clean up any old width/height styles
            firstPanel.style.width = '';
            secondPanel.style.width = '';
            firstPanel.style.height = '';
            secondPanel.style.height = '';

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
                // Clear inline layout styles so it takes full space
                sibling.element.style.flex = '';
                sibling.element.style.flexBasis = '';
                sibling.element.style.width = '';
                sibling.element.style.height = '';
            }
        } else if (parent.parent) {
            // Replace parent with sibling in grandparent
            const grandparent = parent.parent;
            const index = grandparent.children.indexOf(parent);
            if (index !== -1) {
                grandparent.children[index] = sibling;
                parent.element.replaceWith(sibling.element);
                sibling.parent = grandparent;
                // Clear inline layout styles
                sibling.element.style.flex = '';
                sibling.element.style.flexBasis = '';
                sibling.element.style.width = '';
                sibling.element.style.height = '';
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
                    } else {
                        // If it IS the last panel and has no tabs, show the welcome screen
                        const welcomeScreen = document.getElementById('welcome-screen');
                        if (welcomeScreen) {
                            welcomeScreen.classList.remove('hidden');
                        }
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
        // Use requestAnimationFrame to prevent ResizeObserver errors
        requestAnimationFrame(() => {
            // Trigger Monaco editor layout updates
            this.panels.forEach(panel => {
                try {
                    const editor = (panel.group.editorManager as any).editor;
                    if (editor && typeof editor.layout === 'function') {
                        // Force layout update in next frame
                        editor.layout();
                    }
                } catch (err) {
                    // Silent fail - editor might not be initialized
                }
            });
        });

        // Also trigger window resize event for other listeners
        window.dispatchEvent(new Event('resize'));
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

        // Cleanup scroll manager
        if (this.scrollManager) {
            this.scrollManager.dispose();
        }

        // Cleanup panel drag manager
        if (this.panelDragManager) {
            this.panelDragManager.dispose();
        }

        // Cleanup edge zones
        if (this.edgeZones) {
            this.edgeZones.dispose();
        }

        // Clear container
        this.rootContainer.innerHTML = '';
        this.splitTree = null;
        this.activePanel = null;
    }
}
