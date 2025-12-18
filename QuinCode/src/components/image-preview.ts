// Image Preview Component - Multi-format image viewer with zoom and pan

export class ImagePreview {
    private container: HTMLElement | null = null;
    private currentImagePath: string | null = null;
    private zoomLevel: number = 1;
    private isDragging: boolean = false;
    private dragStart: { x: number; y: number } = { x: 0, y: 0 };
    private translate: { x: number; y: number } = { x: 0, y: 0 };

    // Supported image formats
    private static readonly SUPPORTED_FORMATS = [
        'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'tiff', 'tif'
    ];

    init(): void {
        this.container = document.getElementById('image-preview-container');
        if (!this.container) {
            this.createContainer();
        }
        this.setupEventListeners();
    }

    private createContainer(): void {
        // Create the image preview container (now positioned within editor area)
        const container = document.createElement('div');
        container.id = 'image-preview-container';
        container.className = 'image-preview-container hidden';
        container.innerHTML = `
            <div class="image-preview-header">
                <div class="image-preview-title">
                    <span class="material-icons">image</span>
                    <span class="image-preview-name"></span>
                </div>
                <div class="image-preview-controls">
                    <button class="image-preview-btn" id="zoom-out" title="Zoom Out (-)">
                        <span class="material-icons">zoom_out</span>
                    </button>
                    <span class="zoom-level">100%</span>
                    <button class="image-preview-btn" id="zoom-in" title="Zoom In (+)">
                        <span class="material-icons">zoom_in</span>
                    </button>
                    <button class="image-preview-btn" id="reset-zoom" title="Reset Zoom (0)">
                        <span class="material-icons">fit_screen</span>
                    </button>
                    <button class="image-preview-btn" id="fullscreen" title="Fullscreen (F)">
                        <span class="material-icons">fullscreen</span>
                    </button>
                </div>
            </div>
            <div class="image-preview-content">
                <div class="image-preview-wrapper">
                    <img class="image-preview-img" src="" alt="Preview">
                </div>
                <div class="image-preview-info">
                    <div class="image-info-row">
                        <span class="info-label">Dimensions:</span>
                        <span class="info-value" id="image-dimensions">-</span>
                    </div>
                    <div class="image-info-row">
                        <span class="info-label">File Size:</span>
                        <span class="info-value" id="image-size">-</span>
                    </div>
                    <div class="image-info-row">
                        <span class="info-label">Format:</span>
                        <span class="info-value" id="image-format">-</span>
                    </div>
                    <div class="image-info-row">
                        <span class="info-label">Path:</span>
                        <span class="info-value" id="image-path">-</span>
                    </div>
                </div>
            </div>
        `;

        // Insert into editor area
        const editorArea = document.getElementById('editor-area');
        if (editorArea) {
            editorArea.appendChild(container);
        } else {
            document.body.appendChild(container);
        }

        this.container = container;
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const zoomInBtn = this.container.querySelector('#zoom-in');
        const zoomOutBtn = this.container.querySelector('#zoom-out');
        const resetZoomBtn = this.container.querySelector('#reset-zoom');
        const fullscreenBtn = this.container.querySelector('#fullscreen');
        const closeBtn = this.container.querySelector('#close-preview');
        const imageWrapper = this.container.querySelector('.image-preview-wrapper');
        const imageElement = this.container.querySelector('.image-preview-img') as HTMLImageElement;

        // Zoom controls
        zoomInBtn?.addEventListener('click', () => this.zoomIn());
        zoomOutBtn?.addEventListener('click', () => this.zoomOut());
        resetZoomBtn?.addEventListener('click', () => this.resetZoom());

        // Fullscreen
        fullscreenBtn?.addEventListener('click', () => this.toggleFullscreen());

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (!this.container?.classList.contains('hidden')) {
                if (e.key === '+' || e.key === '=') this.zoomIn();
                if (e.key === '-') this.zoomOut();
                if (e.key === '0') this.resetZoom();
                if (e.key === 'f' || e.key === 'F') this.toggleFullscreen();
            }
        });

        // Mouse wheel zoom
        imageWrapper?.addEventListener('wheel', (e) => {
            const wheelEvent = e as WheelEvent;
            wheelEvent.preventDefault();
            if (wheelEvent.deltaY < 0) {
                this.zoomIn();
            } else {
                this.zoomOut();
            }
        });

        // Pan with mouse drag
        if (imageWrapper && imageElement) {
            imageWrapper.addEventListener('mousedown', (e) => {
                const mouseEvent = e as MouseEvent;
                if (this.zoomLevel > 1) {
                    this.isDragging = true;
                    this.dragStart = { x: mouseEvent.clientX - this.translate.x, y: mouseEvent.clientY - this.translate.y };
                    (imageWrapper as HTMLElement).style.cursor = 'grabbing';
                }
            });

            document.addEventListener('mousemove', (e) => {
                const mouseEvent = e as MouseEvent;
                if (this.isDragging) {
                    this.translate = {
                        x: mouseEvent.clientX - this.dragStart.x,
                        y: mouseEvent.clientY - this.dragStart.y
                    };
                    this.updateImageTransform();
                }
            });

            document.addEventListener('mouseup', () => {
                if (this.isDragging) {
                    this.isDragging = false;
                    if (imageWrapper) {
                        (imageWrapper as HTMLElement).style.cursor = this.zoomLevel > 1 ? 'grab' : 'default';
                    }
                }
            });
        }

        // Load image info when image loads
        imageElement?.addEventListener('load', () => {
            this.updateImageInfo();
        });
    }

    static isImageFile(fileName: string): boolean {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        return ImagePreview.SUPPORTED_FORMATS.includes(ext);
    }

    // Show image inline in the editor area (called by TabManager)
    showInline(imageData: string, fileName: string, filePath: string, fileSize: number): void {
        if (!this.container) {
            this.createContainer();
            this.setupEventListeners();
        }

        this.currentImagePath = filePath;
        const imageElement = this.container?.querySelector('.image-preview-img') as HTMLImageElement;
        const nameElement = this.container?.querySelector('.image-preview-name');
        const sizeEl = this.container?.querySelector('#image-size');

        if (imageElement && nameElement) {
            // Reset zoom and pan
            this.zoomLevel = 1;
            this.translate = { x: 0, y: 0 };
            this.updateImageTransform();
            this.updateZoomDisplay();

            // Set image source using base64 data URL
            imageElement.src = imageData;
            nameElement.textContent = fileName;

            // Update file size
            if (sizeEl) {
                sizeEl.textContent = this.formatFileSize(fileSize);
            }

            // Show the preview container
            this.container?.classList.remove('hidden');

            // Hide the editor container
            const editorContainer = document.getElementById('editor-container');
            editorContainer?.classList.add('hidden');
        }
    }

    // Hide image preview (called by TabManager when switching to text tab)
    hide(): void {
        this.container?.classList.add('hidden');

        // Show the editor container
        const editorContainer = document.getElementById('editor-container');
        editorContainer?.classList.remove('hidden');

        this.currentImagePath = null;
        this.zoomLevel = 1;
        this.translate = { x: 0, y: 0 };
    }

    // Keep the old async openImage method for file explorer compatibility 
    async openImage(filePath: string): Promise<void> {  
        const fileName = filePath.split(/[/\\]/).pop() || filePath;  

        // Check if it's a supported image format
        if (!ImagePreview.isImageFile(fileName)) {
            console.error('Unsupported image format:', fileName);
            return;
        }

        // Read the image file as base64
        const result = await window.electronAPI.readImage(filePath);
        if (result.success && result.dataUrl) {
            // Use showInline to display
            this.showInline(result.dataUrl, fileName, filePath, result.size || 0);
        } else {
            console.error('Failed to load image:', result.error);
        }
    }

    private zoomIn(): void {
        this.zoomLevel = Math.min(this.zoomLevel + 0.25, 5);
        this.updateImageTransform();
        this.updateZoomDisplay();
    }

    private zoomOut(): void {
        this.zoomLevel = Math.max(this.zoomLevel - 0.25, 0.25);
        this.updateImageTransform();
        this.updateZoomDisplay();
    }

    private resetZoom(): void {
        this.zoomLevel = 1;
        this.translate = { x: 0, y: 0 };
        this.updateImageTransform();
        this.updateZoomDisplay();
    }

    private updateImageTransform(): void {
        const imageElement = this.container?.querySelector('.image-preview-img') as HTMLImageElement;
        if (imageElement) {
            imageElement.style.transform = `scale(${this.zoomLevel}) translate(${this.translate.x / this.zoomLevel}px, ${this.translate.y / this.zoomLevel}px)`;
        }

        const imageWrapper = this.container?.querySelector('.image-preview-wrapper') as HTMLElement;
        if (imageWrapper) {
            imageWrapper.style.cursor = this.zoomLevel > 1 ? 'grab' : 'default';
        }
    }

    private updateZoomDisplay(): void {
        const zoomDisplay = this.container?.querySelector('.zoom-level');
        if (zoomDisplay) {
            zoomDisplay.textContent = `${Math.round(this.zoomLevel * 100)}%`;
        }
    }

    private async updateImageInfo(): Promise<void> {
        const imageElement = this.container?.querySelector('.image-preview-img') as HTMLImageElement;
        if (!imageElement || !this.currentImagePath) return;

        // Update dimensions
        const dimensionsEl = this.container?.querySelector('#image-dimensions');
        if (dimensionsEl) {
            dimensionsEl.textContent = `${imageElement.naturalWidth} × ${imageElement.naturalHeight}px`;
        }

        // Update format
        const formatEl = this.container?.querySelector('#image-format');
        if (formatEl && this.currentImagePath) {
            const ext = this.currentImagePath.split('.').pop()?.toUpperCase() || 'Unknown';
            formatEl.textContent = ext;
        }

        // Update path
        const pathEl = this.container?.querySelector('#image-path');
        if (pathEl) {
            pathEl.textContent = this.currentImagePath;
        }
    }

    private formatFileSize(bytes: number): string {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
    }

    private toggleFullscreen(): void {
        if (!document.fullscreenElement) {
            this.container?.requestFullscreen();
        } else {
            document.exitFullscreen();
        }
    }
}
