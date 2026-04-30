// Screen Edge Drop Zones - Create splits by dragging to screen edges

export class ScreenEdgeZones {
    private zones: Map<string, HTMLElement> = new Map();
    private activeZone: string | null = null;
    private onEdgeDrop: ((edge: string, data: any) => void) | null = null;

    init(onDropCallback: (edge: string, data: any) => void): void {
        this.onEdgeDrop = onDropCallback;
        this.createEdgeZones();
    }

    private createEdgeZones(): void {
        const edges = [
            { name: 'left', position: 'left: 0; top: 0; width: 80px; height: 100%;' },
            { name: 'right', position: 'right: 0; top: 0; width: 80px; height: 100%;' },
            { name: 'top', position: 'left: 0; top: 0; width: 100%; height: 60px;' },
            { name: 'bottom', position: 'left: 0; bottom: 0; width: 100%; height: 60px;' }
        ];

        edges.forEach(edge => {
            const zone = document.createElement('div');
            zone.className = `screen-edge-zone edge-${edge.name}`;
            zone.dataset.edge = edge.name;
            zone.style.cssText = `
                position: fixed;
                ${edge.position}
                background: transparent;
                z-index: 9998;
                display: none;
                transition: all 0.2s ease;
            `;

            // Drag events
            zone.addEventListener('dragenter', (e) => {
                e.preventDefault();
                this.highlightZone(edge.name);
            });

            zone.addEventListener('dragover', (e) => {
                e.preventDefault();
                if (e.dataTransfer) {
                    e.dataTransfer.dropEffect = 'move';
                }
            });

            zone.addEventListener('dragleave', (e) => {
                if (e.target === zone) {
                    this.unhighlightZone(edge.name);
                }
            });

            zone.addEventListener('drop', (e) => {
                e.preventDefault();
                this.handleDrop(edge.name, e);
            });

            document.body.appendChild(zone);
            this.zones.set(edge.name, zone);
        });
    }

    private highlightZone(edge: string): void {
        this.activeZone = edge;
        const zone = this.zones.get(edge);
        if (!zone) return;

        zone.classList.add('highlighted');

        // Add preview overlay
        const preview = document.createElement('div');
        preview.className = 'edge-zone-preview';
        preview.dataset.edge = edge;

        const position = this.getPreviewPosition(edge);
        preview.style.cssText = `
            position: fixed;
            ${position}
            background: rgba(0, 122, 204, 0.2);
            border: 3px dashed var(--accent-primary);
            pointer-events: none;
            z-index: 9999;
            animation: edge-preview-pulse 1s ease-in-out infinite;
        `;

        // Add label
        const label = document.createElement('div');
        label.className = 'edge-zone-label';
        label.textContent = this.getEdgeLabel(edge);
        label.style.cssText = `
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: var(--accent-primary);
            color: white;
            padding: 8px 16px;
            border-radius: 4px;
            font-weight: 600;
            font-size: 14px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        `;
        preview.appendChild(label);

        document.body.appendChild(preview);
        zone.dataset.previewId = preview.className;
    }

    private unhighlightZone(edge: string): void {
        if (this.activeZone !== edge) return;

        this.activeZone = null;
        const zone = this.zones.get(edge);
        if (!zone) return;

        zone.classList.remove('highlighted');

        // Remove preview
        const previews = document.querySelectorAll(`.edge-zone-preview[data-edge="${edge}"]`);
        previews.forEach(p => p.remove());
    }

    private getPreviewPosition(edge: string): string {
        switch (edge) {
            case 'left':
                return 'left: 0; top: 0; width: 50%; height: 100%;';
            case 'right':
                return 'right: 0; top: 0; width: 50%; height: 100%;';
            case 'top':
                return 'left: 0; top: 0; width: 100%; height: 50%;';
            case 'bottom':
                return 'left: 0; bottom: 0; width: 100%; height: 50%;';
            default:
                return '';
        }
    }

    private getEdgeLabel(edge: string): string {
        const labels: Record<string, string> = {
            'left': '← Split Left',
            'right': 'Split Right →',
            'top': '↑ Split Top',
            'bottom': 'Split Bottom ↓'
        };
        return labels[edge] || '';
    }

    private handleDrop(edge: string, e: DragEvent): void {
        this.unhighlightZone(edge);

        if (!this.onEdgeDrop) return;

        try {
            const data = e.dataTransfer?.getData('text/plain');
            if (data) {
                const parsedData = JSON.parse(data);
                this.onEdgeDrop(edge, parsedData);
            }
        } catch (err) {
            console.error('Error handling edge drop:', err);
        }
    }

    show(): void {
        this.zones.forEach(zone => {
            zone.style.display = 'block';
        });
    }

    hide(): void {
        this.zones.forEach(zone => {
            zone.style.display = 'none';
        });

        // Clear all previews
        document.querySelectorAll('.edge-zone-preview').forEach(p => p.remove());
    }

    dispose(): void {
        this.zones.forEach(zone => zone.remove());
        this.zones.clear();
        document.querySelectorAll('.edge-zone-preview').forEach(p => p.remove());
    }
}
