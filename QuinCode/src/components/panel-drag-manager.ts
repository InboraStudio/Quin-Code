// Panel Drag Manager - Drag entire panels to reposition them

import { SplitPanel } from './split-view-manager';

export interface PanelDragData {
    panelId: string;
    sourceIndex: number;
    allTabs: any[];
}

export class PanelDragManager {
    private draggedPanel: SplitPanel | null = null;
    private panelGhost: HTMLElement | null = null;
    private dropPreview: HTMLElement | null = null;
    private onDrop: ((data: PanelDragData, targetPanelId: string, zone: string) => void) | null = null;
    
    private activeZone: string | null = null;
    private targetPanelId: string | null = null;
    private glassOverlay: HTMLElement | null = null;

    private boundDragOver: (e: DragEvent) => void;
    private boundDrop: (e: DragEvent) => void;
    private boundCleanup: () => void;

    constructor() {
        this.createGlassOverlay();
        this.boundDragOver = this.handleGlobalDragOver.bind(this);
        this.boundDrop = this.handleGlobalDrop.bind(this);
        this.boundCleanup = this.cleanupDrag.bind(this);

        document.addEventListener('dragover', this.boundDragOver, { capture: true });
        document.addEventListener('drop', this.boundDrop, { capture: true });
        window.addEventListener('mouseup', this.boundCleanup);
        window.addEventListener('dragend', this.boundCleanup);
    }

    private createGlassOverlay(): void {
        this.glassOverlay = document.createElement('div');
        this.glassOverlay.className = 'panel-drag-glass-overlay';
        this.glassOverlay.style.cssText = `
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            z-index: 9998;
            background: transparent;
            display: none;
        `;
        document.body.appendChild(this.glassOverlay);
    }

    enablePanelDragging(panel: SplitPanel, onDropCallback: (data: PanelDragData, targetPanelId: string, zone: string) => void): void {
        this.onDrop = onDropCallback;

        // Tag the panel
        panel.element.dataset.panelDragId = panel.id;

        // Create drag handle in tabs container
        const handle = this.createDragHandle(panel);
        const tabsContainer = panel.element.querySelector('.tabs-container');

        if (tabsContainer && !tabsContainer.querySelector('.panel-drag-handle')) {
            tabsContainer.insertBefore(handle, tabsContainer.firstChild);
        }

        // Enable dragging by header
        handle.draggable = true;
        handle.addEventListener('dragstart', (e) => {
            this.handleDragStart(panel, e);
        });
        
        handle.addEventListener('dragend', () => {
            this.cleanupDrag();
        });
    }

    private createDragHandle(panel: SplitPanel): HTMLElement {
        const handle = document.createElement('div');
        handle.className = 'panel-drag-handle';
        handle.title = 'Drag to reposition panel';
        handle.innerHTML = `
            <span class="material-icons">drag_indicator</span>
        `;
        return handle;
    }

    private handleDragStart(panel: SplitPanel, e: DragEvent): void {
        this.draggedPanel = panel;

        const data: PanelDragData = {
            panelId: panel.id,
            sourceIndex: 0,
            allTabs: (panel.group as any).tabs || []
        };

        if (e.dataTransfer) {
            e.dataTransfer.setData('application/x-quincode-panel', JSON.stringify(data));
            e.dataTransfer.effectAllowed = 'move';
        }

        // Create ghost
        setTimeout(() => this.createPanelGhost(panel), 0);

        // Show glass overlay to prevent Monaco from swallowing mouse events
        if (this.glassOverlay) {
            this.glassOverlay.style.display = 'block';
        }

        panel.element.classList.add('panel-dragging');
    }

    private createPanelGhost(panel: SplitPanel): void {
        if (this.panelGhost) return;

        // Clone the panel element
        this.panelGhost = panel.element.cloneNode(true) as HTMLElement;
        this.panelGhost.classList.add('panel-ghost');
        this.panelGhost.style.position = 'fixed';
        this.panelGhost.style.pointerEvents = 'none';
        this.panelGhost.style.zIndex = '10000';
        this.panelGhost.style.opacity = '0.7';

        // Get original dimensions
        const rect = panel.element.getBoundingClientRect();
        this.panelGhost.style.width = rect.width + 'px';
        this.panelGhost.style.height = rect.height + 'px';
        this.panelGhost.style.left = '-10000px';

        document.body.appendChild(this.panelGhost);
    }

    private handleGlobalDragOver(e: DragEvent): void {
        if (!this.draggedPanel || !e.dataTransfer?.types.includes('application/x-quincode-panel')) {
            return;
        }

        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';

        // Move ghost
        if (this.panelGhost) {
            this.panelGhost.style.left = (e.clientX - 20) + 'px';
            this.panelGhost.style.top = (e.clientY - 20) + 'px';
        }

        // Find target panel
        const elements = document.elementsFromPoint(e.clientX, e.clientY);
        const panelElement = elements.find(el => el.classList.contains('split-panel')) as HTMLElement;

        if (!panelElement || !panelElement.dataset.panelDragId) {
            this.hideDropPreview();
            this.activeZone = null;
            this.targetPanelId = null;
            return;
        }

        const targetId = panelElement.dataset.panelDragId;
        
        // Don't drop on itself
        if (targetId === this.draggedPanel.id) {
            this.hideDropPreview();
            this.activeZone = null;
            this.targetPanelId = null;
            return;
        }

        this.targetPanelId = targetId;

        // Calculate zone
        const rect = panelElement.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const width = rect.width;
        const height = rect.height;

        let zone = 'swap'; // default center is swap

        if (x < width * 0.25) zone = 'left';
        else if (x > width * 0.75) zone = 'right';
        else if (y < height * 0.25) zone = 'top';
        else if (y > height * 0.75) zone = 'bottom';
        else zone = 'swap'; // central 50%

        this.activeZone = zone;
        this.showDropPreview(zone, panelElement);
    }

    private handleGlobalDrop(e: DragEvent): void {
        if (!this.draggedPanel || !e.dataTransfer?.types.includes('application/x-quincode-panel')) {
            return;
        }

        e.preventDefault();

        if (this.activeZone && this.targetPanelId && this.onDrop) {
            const data: PanelDragData = {
                panelId: this.draggedPanel.id,
                sourceIndex: 0,
                allTabs: []
            };
            this.onDrop(data, this.targetPanelId, this.activeZone);
        }

        this.cleanupDrag();
    }

    showDropPreview(zone: string, targetElement: HTMLElement): void {
        if (!this.dropPreview) {
            this.dropPreview = document.createElement('div');
            this.dropPreview.className = 'panel-drop-preview';
            this.dropPreview.style.cssText = `
                position: fixed;
                background: rgba(0, 122, 204, 0.15);
                border: 3px dashed var(--accent-primary);
                border-radius: 8px;
                pointer-events: none;
                z-index: 9999;
                animation: preview-pulse 1s ease-in-out infinite;
                box-shadow: 0 8px 32px rgba(0, 122, 204, 0.3);
                transition: all 0.1s ease-out;
            `;
            document.body.appendChild(this.dropPreview);
        }

        const rect = this.calculatePreviewRect(zone, targetElement);
        this.dropPreview.style.left = `${rect.left}px`;
        this.dropPreview.style.top = `${rect.top}px`;
        this.dropPreview.style.width = `${rect.width}px`;
        this.dropPreview.style.height = `${rect.height}px`;
        this.dropPreview.style.display = 'block';
    }

    private calculatePreviewRect(zone: string, element: HTMLElement): DOMRect {
        const rect = element.getBoundingClientRect();

        switch (zone) {
            case 'left':
                return new DOMRect(rect.left, rect.top, rect.width / 2, rect.height);
            case 'right':
                return new DOMRect(rect.left + rect.width / 2, rect.top, rect.width / 2, rect.height);
            case 'top':
                return new DOMRect(rect.left, rect.top, rect.width, rect.height / 2);
            case 'bottom':
                return new DOMRect(rect.left, rect.top + rect.height / 2, rect.width, rect.height / 2);
            case 'swap':
                // Swap covers the whole element slightly inset
                return new DOMRect(rect.left + 5, rect.top + 5, rect.width - 10, rect.height - 10);
            default:
                return rect;
        }
    }

    hideDropPreview(): void {
        if (this.dropPreview) {
            this.dropPreview.style.display = 'none';
        }
    }

    getDraggedPanel(): SplitPanel | null {
        return this.draggedPanel;
    }

    private cleanupDrag(): void {
        if (this.panelGhost) {
            this.panelGhost.remove();
            this.panelGhost = null;
        }

        if (this.glassOverlay) {
            this.glassOverlay.style.display = 'none';
        }

        this.hideDropPreview();

        if (this.draggedPanel) {
            this.draggedPanel.element.classList.remove('panel-dragging');
            this.draggedPanel = null;
        }
        
        this.activeZone = null;
        this.targetPanelId = null;
    }

    dispose(): void {
        this.cleanupDrag();
        if (this.dropPreview) {
            this.dropPreview.remove();
            this.dropPreview = null;
        }
        if (this.glassOverlay) {
            this.glassOverlay.remove();
            this.glassOverlay = null;
        }
        document.removeEventListener('dragover', this.boundDragOver, { capture: true });
        document.removeEventListener('drop', this.boundDrop, { capture: true });
        window.removeEventListener('mouseup', this.boundCleanup);
        window.removeEventListener('dragend', this.boundCleanup);
    }
}
