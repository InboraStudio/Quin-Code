// Tab Drag and Drop Manager - Professional split creation like VS Code

export interface DropZoneInfo {
    direction: 'left' | 'right' | 'top' | 'bottom' | 'center';
    rect: DOMRect;
}

export class TabDragDropManager {
    private draggedTabId: string | null = null;
    private draggedSourceGroupId: string | null = null;
    private dropZoneOverlay: HTMLElement | null = null;
    private activeDropZone: string | null = null;
    private ghostElement: HTMLElement | null = null;

    constructor() {
        this.createDropZoneOverlay();
    }

    private createDropZoneOverlay(): void {
        this.dropZoneOverlay = document.createElement('div');
        this.dropZoneOverlay.className = 'drop-zone-overlay';
        this.dropZoneOverlay.style.display = 'none';
        this.dropZoneOverlay.innerHTML = `
            <div class="drop-zone drop-zone-left" data-zone="left">
                <div class="drop-zone-indicator">
                    <span class="material-icons">west</span>
                    <span class="drop-zone-label">Split Left</span>
                </div>
            </div>
            <div class="drop-zone drop-zone-right" data-zone="right">
                <div class="drop-zone-indicator">
                    <span class="material-icons">east</span>
                    <span class="drop-zone-label">Split Right</span>
                </div>
            </div>
            <div class="drop-zone drop-zone-top" data-zone="top">
                <div class="drop-zone-indicator">
                    <span class="material-icons">north</span>
                    <span class="drop-zone-label">Split Top</span>
                </div>
            </div>
            <div class="drop-zone drop-zone-bottom" data-zone="bottom">
                <div class="drop-zone-indicator">
                    <span class="material-icons">south</span>
                    <span class="drop-zone-label">Split Bottom</span>
                </div>
            </div>
            <div class="drop-zone drop-zone-center" data-zone="center">
                <div class="drop-zone-indicator">
                    <span class="material-icons">add</span>
                    <span class="drop-zone-label">Add to Panel</span>
                </div>
            </div>
        `;
        document.body.appendChild(this.dropZoneOverlay);

        // Add hover listeners to drop zones
        const zones = this.dropZoneOverlay.querySelectorAll('.drop-zone');
        zones.forEach(zone => {
            zone.addEventListener('mouseenter', () => {
                this.activeDropZone = zone.getAttribute('data-zone');
                this.updateDropZoneHighlight();
            });
            zone.addEventListener('mouseleave', () => {
                this.activeDropZone = null;
                this.updateDropZoneHighlight();
            });
        });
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
                e.dataTransfer.setData('text/plain', JSON.stringify({ tabId, groupId }));

                // Use custom drag image if ghost exists
                if (this.ghostElement) {
                    e.dataTransfer.setDragImage(this.ghostElement, 0, 0);
                }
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
        panelElement.addEventListener('dragenter', (e) => {
            e.preventDefault();
            if (this.draggedTabId) {
                this.showDropZones(panelElement);
            }
        });

        panelElement.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (e.dataTransfer) {
                e.dataTransfer.dropEffect = 'move';
            }
        });

        panelElement.addEventListener('dragleave', (e) => {
            // Only hide if we're actually leaving the panel
            if (e.target === panelElement) {
                this.hideDropZones();
            }
        });

        panelElement.addEventListener('drop', (e) => {
            e.preventDefault();

            if (!this.draggedTabId || !this.activeDropZone) {
                this.cleanup();
                return;
            }

            const dropData = {
                tabId: this.draggedTabId,
                sourceGroupId: this.draggedSourceGroupId,
                targetGroupId: groupId,
                dropZone: this.activeDropZone
            };

            onDrop(dropData);
            this.cleanup();
        });
    }

    private showDropZones(panelElement: HTMLElement): void {
        if (!this.dropZoneOverlay) return;

        const rect = panelElement.getBoundingClientRect();

        // Position overlay over the panel
        this.dropZoneOverlay.style.display = 'block';
        this.dropZoneOverlay.style.left = rect.left + 'px';
        this.dropZoneOverlay.style.top = rect.top + 'px';
        this.dropZoneOverlay.style.width = rect.width + 'px';
        this.dropZoneOverlay.style.height = rect.height + 'px';
    }

    private hideDropZones(): void {
        if (this.dropZoneOverlay) {
            this.dropZoneOverlay.style.display = 'none';
        }
        this.activeDropZone = null;
    }

    private updateDropZoneHighlight(): void {
        if (!this.dropZoneOverlay) return;

        const zones = this.dropZoneOverlay.querySelectorAll('.drop-zone');
        zones.forEach(zone => {
            const zoneType = zone.getAttribute('data-zone');
            if (zoneType === this.activeDropZone) {
                zone.classList.add('drop-zone-active');
            } else {
                zone.classList.remove('drop-zone-active');
            }
        });
    }

    private cleanup(): void {
        this.hideDropZones();
        this.draggedTabId = null;
        this.draggedSourceGroupId = null;
        this.activeDropZone = null;

        // Remove ghost element
        if (this.ghostElement) {
            this.ghostElement.remove();
            this.ghostElement = null;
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
        if (this.dropZoneOverlay) {
            this.dropZoneOverlay.remove();
            this.dropZoneOverlay = null;
        }
        this.cleanup();
    }
}
