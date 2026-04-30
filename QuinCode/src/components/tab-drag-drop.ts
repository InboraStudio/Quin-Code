// Tab Drag and Drop Manager - Professional split creation like VS Code

export interface DropZoneInfo {
    direction: 'left' | 'right' | 'top' | 'bottom' | 'center';
    rect: DOMRect;
}

export class TabDragDropManager {
    private draggedTabId: string | null = null;
    private draggedSourceGroupId: string | null = null;
    
    private activeDropZone: string | null = null;
    private dropPreviewBox: HTMLElement | null = null;
    
    private currentDropCallback: ((data: any) => void) | null = null;
    private currentTargetGroupId: string | null = null;
    
    private ghostElement: HTMLElement | null = null;
    private glassOverlay: HTMLElement | null = null;
    
    // Store reference to global drag handlers so we can remove them if needed
    private boundDragOver: (e: DragEvent) => void;
    private boundDrop: (e: DragEvent) => void;
    private boundCleanup: () => void;
    
    constructor() {
        this.createDropPreviewBox();
        this.createGlassOverlay();
        
        // Listen to drag events globally to calculate zones smoothly
        this.boundDragOver = this.handleGlobalDragOver.bind(this);
        this.boundDrop = this.handleGlobalDrop.bind(this);
        this.boundCleanup = this.cleanup.bind(this);
        
        document.addEventListener('dragover', this.boundDragOver, { capture: true });
        document.addEventListener('drop', this.boundDrop, { capture: true });
        window.addEventListener('mouseup', this.boundCleanup);
        window.addEventListener('dragend', this.boundCleanup);
    }
    
    private createDropPreviewBox(): void {
        this.dropPreviewBox = document.createElement('div');
        this.dropPreviewBox.className = 'tab-drop-preview';
        this.dropPreviewBox.style.cssText = `
            position: fixed;
            background: rgba(0, 122, 204, 0.15);
            border: 3px dashed var(--accent-primary);
            border-radius: 8px;
            pointer-events: none;
            z-index: 9999;
            display: none;
            animation: preview-pulse 1s ease-in-out infinite;
            box-shadow: 0 8px 32px rgba(0, 122, 204, 0.3);
            transition: all 0.1s ease-out;
        `;
        document.body.appendChild(this.dropPreviewBox);
    }
    
    private createGlassOverlay(): void {
        this.glassOverlay = document.createElement('div');
        this.glassOverlay.className = 'tab-drag-glass-overlay';
        this.glassOverlay.style.cssText = `
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            z-index: 9998;
            background: transparent;
            display: none;
        `;
        document.body.appendChild(this.glassOverlay);
    }
    
    enableTabDragging(tabElement: HTMLElement, tabId: string, groupId: string): void {
        tabElement.draggable = true;

        tabElement.addEventListener('dragstart', (e) => {
            this.draggedTabId = tabId;
            this.draggedSourceGroupId = groupId;

            // Create ghost element
            this.createGhostElement(tabElement);

            // Set drag data
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('application/x-quincode-tab', JSON.stringify({ tabId, groupId }));

                // Use custom drag image if ghost exists
                if (this.ghostElement) {
                    e.dataTransfer.setDragImage(this.ghostElement, 0, 0);
                }
            }

            // Show glass overlay to prevent Monaco from swallowing mouse events
            if (this.glassOverlay) {
                this.glassOverlay.style.display = 'block';
            }

            tabElement.classList.add('tab-dragging');
        });

        tabElement.addEventListener('dragend', () => {
            this.cleanup();
        });
    }

    private createGhostElement(tabElement: HTMLElement): void {
        this.ghostElement = tabElement.cloneNode(true) as HTMLElement;
        this.ghostElement.style.position = 'absolute';
        this.ghostElement.style.top = '-1000px';
        this.ghostElement.style.left = '-1000px';
        this.ghostElement.style.opacity = '0.8';
        this.ghostElement.style.pointerEvents = 'none';
        this.ghostElement.style.zIndex = '10000';
        document.body.appendChild(this.ghostElement);
    }

    enablePanelDropZone(panelElement: HTMLElement, groupId: string, onDrop: (data: any) => void): void {
        // Tag the panel element so we can identify it during global dragover
        panelElement.dataset.dropGroupId = groupId;
        // Store callback
        (panelElement as any)._onTabDrop = onDrop;
    }

    private handleGlobalDragOver(e: DragEvent): void {
        // Check if we're dragging a tab
        if (!this.draggedTabId || !e.dataTransfer?.types.includes('application/x-quincode-tab')) {
            return;
        }
        
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        
        // Find if we are over a panel (pierce through the glass overlay)
        const elements = document.elementsFromPoint(e.clientX, e.clientY);
        const panel = elements.find(el => el.classList.contains('split-panel'));
        
        if (!panel || !(panel as HTMLElement).dataset.dropGroupId) {
            this.hideDropPreview();
            this.activeDropZone = null;
            return;
        }
        
        this.currentTargetGroupId = (panel as HTMLElement).dataset.dropGroupId || null;
        this.currentDropCallback = (panel as any)._onTabDrop;
        
        // Calculate relative coordinates
        const rect = panel.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        const width = rect.width;
        const height = rect.height;
        
        // Calculate zones (25% edges, 50% center)
        let zone = 'center';
        
        if (x < width * 0.25) zone = 'left';
        else if (x > width * 0.75) zone = 'right';
        else if (y < height * 0.25) zone = 'top';
        else if (y > height * 0.75) zone = 'bottom';
        
        this.activeDropZone = zone;
        this.showDropPreview(zone, rect);
    }
    
    private showDropPreview(zone: string, panelRect: DOMRect): void {
        if (!this.dropPreviewBox) return;
        
        this.dropPreviewBox.style.display = 'block';
        
        let left = panelRect.left;
        let top = panelRect.top;
        let width = panelRect.width;
        let height = panelRect.height;
        
        switch (zone) {
            case 'left':
                width = panelRect.width / 2;
                break;
            case 'right':
                left = panelRect.left + panelRect.width / 2;
                width = panelRect.width / 2;
                break;
            case 'top':
                height = panelRect.height / 2;
                break;
            case 'bottom':
                top = panelRect.top + panelRect.height / 2;
                height = panelRect.height / 2;
                break;
            case 'center':
                break;
        }
        
        this.dropPreviewBox.style.left = `${left}px`;
        this.dropPreviewBox.style.top = `${top}px`;
        this.dropPreviewBox.style.width = `${width}px`;
        this.dropPreviewBox.style.height = `${height}px`;
    }
    
    private hideDropPreview(): void {
        if (this.dropPreviewBox) {
            this.dropPreviewBox.style.display = 'none';
        }
    }
    
    private handleGlobalDrop(e: DragEvent): void {
        if (!this.draggedTabId || !e.dataTransfer?.types.includes('application/x-quincode-tab')) {
            return;
        }
        
        e.preventDefault();
        
        if (this.activeDropZone && this.currentDropCallback && this.currentTargetGroupId) {
            const dropData = {
                tabId: this.draggedTabId,
                sourceGroupId: this.draggedSourceGroupId,
                targetGroupId: this.currentTargetGroupId,
                dropZone: this.activeDropZone
            };
            
            this.currentDropCallback(dropData);
        }
        
        this.cleanup();
    }
    
    private cleanup(): void {
        this.hideDropPreview();
        this.draggedTabId = null;
        this.draggedSourceGroupId = null;
        this.activeDropZone = null;
        this.currentTargetGroupId = null;
        this.currentDropCallback = null;

        // Remove ghost element
        if (this.ghostElement) {
            this.ghostElement.remove();
            this.ghostElement = null;
        }

        // Hide glass overlay
        if (this.glassOverlay) {
            this.glassOverlay.style.display = 'none';
        }

        // Remove dragging class from all tabs
        document.querySelectorAll('.tab-dragging').forEach(el => {
            el.classList.remove('tab-dragging');
        });
    }

    getDropZoneInfo(): { zone: string | null; tabId: string | null; sourceGroupId: string | null } {
        return {
            zone: this.activeDropZone,
            tabId: this.draggedTabId,
            sourceGroupId: this.draggedSourceGroupId
        };
    }

    dispose(): void {
        if (this.dropPreviewBox) {
            this.dropPreviewBox.remove();
            this.dropPreviewBox = null;
        }
        if (this.glassOverlay) {
            this.glassOverlay.remove();
            this.glassOverlay = null;
        }
        document.removeEventListener('dragover', this.boundDragOver, { capture: true });
        document.removeEventListener('drop', this.boundDrop, { capture: true });
        window.removeEventListener('mouseup', this.boundCleanup);
        window.removeEventListener('dragend', this.boundCleanup);
        this.cleanup();
    }
}
