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

        // Create split toolbar
        const toolbar = this.createPanelToolbar(panelId);
        panelElement.appendChild(toolbar);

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

        const panel: SplitPanel = {
            id: panelId,
            element: panelElement,
            group: group
        };

        // Add click handler to set active panel
        panelElement.addEventListener('mousedown', () => {
            this.setActivePanel(panel);
        });

        return panel;
    }

    private createPanelToolbar(panelId: string): HTMLElement {
        const toolbar = document.createElement('div');
        toolbar.className = 'split-toolbar';
        toolbar.innerHTML = `
            <div class="split-toolbar-controls">
                <button class="split-btn split-btn-right" data-panel-id="${panelId}" title="Split Right (Alt+\\)" aria-label="Split Right">
                    <span class="material-icons">vertical_split</span>
                </button>
                <button class="split-btn split-btn-down" data-panel-id="${panelId}" title="Split Down (Alt+Shift+\\)" aria-label="Split Down">
                    <span class="material-icons">horizontal_split</span>
                </button>
                <button class="split-btn split-btn-close" data-panel-id="${panelId}" title="Close Split (Ctrl+Shift+W)" aria-label="Close Split">
                    <span class="material-icons">close</span>
                </button>
            </div>
        `;

        // Add event listeners
        toolbar.querySelector('.split-btn-right')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.splitPanel(panelId, 'vertical');
        });

        toolbar.querySelector('.split-btn-down')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.splitPanel(panelId, 'horizontal');
        });

        toolbar.querySelector('.split-btn-close')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closePanel(panelId);
        });

        return toolbar;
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

        // Clear container
        this.rootContainer.innerHTML = '';
        this.splitTree = null;
        this.activePanel = null;
    }
}
