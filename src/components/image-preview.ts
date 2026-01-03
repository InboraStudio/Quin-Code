// Image Preview Component - Multi-format image viewer with zoom and pan
import * as pdfjsLib from 'pdfjs-dist';

// Configure worker to load from public directory (static asset)
// Use relative path to work in both dev and production modes
pdfjsLib.GlobalWorkerOptions.workerSrc = './pdf.worker.min.js';

export class ImagePreview {
    private container: HTMLElement | null = null;
    private currentImagePath: string | null = null;
    private zoomLevel: number = 1;
    private isDragging: boolean = false;
    private dragStart: { x: number; y: number } = { x: 0, y: 0 };
    private translate: { x: number; y: number } = { x: 0, y: 0 };
    private editorToHide: HTMLElement | null = null;

    // PDF-specific properties
    private pdfDocument: any = null;
    private currentPage: number = 1;
    private totalPages: number = 0;
    private currentMode: 'image' | 'pdf' = 'image';


    // Supported image formats
    private static readonly SUPPORTED_FORMATS = [
        'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'tiff', 'tif'
    ];

    // Supported PDF format
    private static readonly PDF_FORMAT = 'pdf';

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
                    <span class="material-icons preview-icon">image</span>
                    <span class="image-preview-name"></span>
                </div>
                <div class="image-preview-controls">
                    <button class="image-preview-btn pdf-controls" id="prev-page" title="Previous Page" style="display: none;">
                        <span class="material-icons">navigate_before</span>
                    </button>
                    <span class="pdf-page-info pdf-controls" style="display: none;">Page <span id="current-page">1</span> / <span id="total-pages">1</span></span>
                    <button class="image-preview-btn pdf-controls" id="next-page" title="Next Page" style="display: none;">
                        <span class="material-icons">navigate_next</span>
                    </button>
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
                    <canvas class="pdf-preview-canvas" style="display: none;"></canvas>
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

        // PDF navigation controls
        const prevPageBtn = this.container.querySelector('#prev-page');
        const nextPageBtn = this.container.querySelector('#next-page');

        // Zoom controls
        zoomInBtn?.addEventListener('click', () => this.zoomIn());
        zoomOutBtn?.addEventListener('click', () => this.zoomOut());
        resetZoomBtn?.addEventListener('click', () => this.resetZoom());

        // Fullscreen
        fullscreenBtn?.addEventListener('click', () => this.toggleFullscreen());

        // PDF page navigation
        prevPageBtn?.addEventListener('click', () => this.previousPage());
        nextPageBtn?.addEventListener('click', () => this.nextPage());

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (!this.container?.classList.contains('hidden')) {
                if (e.key === '+' || e.key === '=') this.zoomIn();
                if (e.key === '-') this.zoomOut();
                if (e.key === '0') this.resetZoom();
                if (e.key === 'f' || e.key === 'F') this.toggleFullscreen();

                // PDF page navigation shortcuts
                if (this.currentMode === 'pdf') {
                    if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.previousPage();
                    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.nextPage();
                }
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

    static isPdfFile(fileName: string): boolean {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        return ext === ImagePreview.PDF_FORMAT;
    }

    // Show image inline in the editor area (called by TabManager)
    showInline(imageData: string, fileName: string, filePath: string, fileSize: number, parent: HTMLElement, editorToHide: HTMLElement): void {
        if (!this.container) {
            this.createContainer();
            this.setupEventListeners();
        }

        // Reparent container if needed
        if (this.container && this.container.parentElement !== parent) {
            parent.appendChild(this.container);
        }

        this.editorToHide = editorToHide;

        this.currentImagePath = filePath;
        this.currentMode = 'image';

        const imageElement = this.container?.querySelector('.image-preview-img') as HTMLImageElement;
        const canvasElement = this.container?.querySelector('.pdf-preview-canvas') as HTMLCanvasElement;
        const nameElement = this.container?.querySelector('.image-preview-name');
        const sizeEl = this.container?.querySelector('#image-size');

        if (imageElement && nameElement) {
            // Reset zoom and pan
            this.zoomLevel = 1;
            this.translate = { x: 0, y: 0 };
            this.updateImageTransform();
            this.updateZoomDisplay();

            // Hide PDF canvas and controls, show image
            if (canvasElement) canvasElement.style.display = 'none';
            imageElement.style.display = 'block';

            // Hide PDF controls
            const pdfControls = this.container?.querySelectorAll('.pdf-controls');
            pdfControls?.forEach(ctrl => (ctrl as HTMLElement).style.display = 'none');

            // Update icon to image
            const previewIcon = this.container?.querySelector('.preview-icon');
            if (previewIcon) previewIcon.textContent = 'image';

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
            if (this.editorToHide) {
                this.editorToHide.classList.add('hidden');
            }
        }
    }


    // Show PDF inline in the editor area (called by TabManager)
    async showPdf(pdfData: ArrayBuffer, fileName: string, filePath: string, fileSize: number, parent: HTMLElement, editorToHide: HTMLElement): Promise<void> {
        if (!this.container) {
            this.createContainer();
            this.setupEventListeners();
        }

        // Reparent container
        if (this.container && this.container.parentElement !== parent) {
            parent.appendChild(this.container);
        }

        this.editorToHide = editorToHide;

        this.currentImagePath = filePath;
        this.currentMode = 'pdf';

        // Reset zoom and pan
        this.zoomLevel = 1;
        this.translate = { x: 0, y: 0 };
        this.updateZoomDisplay();

        // Hide image element, show canvas
        const imageElement = this.container?.querySelector('.image-preview-img') as HTMLImageElement;
        const canvasElement = this.container?.querySelector('.pdf-preview-canvas') as HTMLCanvasElement;
        if (imageElement) imageElement.style.display = 'none';
        if (canvasElement) canvasElement.style.display = 'block';

        // Show PDF controls
        const pdfControls = this.container?.querySelectorAll('.pdf-controls');
        pdfControls?.forEach(ctrl => (ctrl as HTMLElement).style.display = '');

        // Update icon
        const previewIcon = this.container?.querySelector('.preview-icon');
        if (previewIcon) previewIcon.textContent = 'picture_as_pdf';

        // Update file info
        const nameElement = this.container?.querySelector('.image-preview-name');
        const sizeEl = this.container?.querySelector('#image-size');
        const formatEl = this.container?.querySelector('#image-format');
        const pathEl = this.container?.querySelector('#image-path');

        if (nameElement) nameElement.textContent = fileName;
        if (sizeEl) sizeEl.textContent = this.formatFileSize(fileSize);
        if (formatEl) formatEl.textContent = 'PDF';
        if (pathEl) pathEl.textContent = filePath;

        try {
            // Clone the ArrayBuffer to prevent it from being detached
            // PDF.js transfers the buffer, making it unusable for future tab switches
            const pdfDataClone = pdfData.slice(0);

            // Load PDF document with the cloned buffer
            const loadingTask = pdfjsLib.getDocument({ data: pdfDataClone });
            this.pdfDocument = await loadingTask.promise;
            this.totalPages = this.pdfDocument.numPages;
            this.currentPage = 1;

            // Update page info
            const totalPagesEl = this.container?.querySelector('#total-pages');
            if (totalPagesEl) totalPagesEl.textContent = String(this.totalPages);

            // Render first page
            await this.renderPdfPage(this.currentPage);

            // Show the preview container
            this.container?.classList.remove('hidden');

            // Hide the editor container
            if (this.editorToHide) {
                this.editorToHide.classList.add('hidden');
            }
        } catch (error) {
            console.error('Error loading PDF:', error);
        }
    }

    // Render a specific PDF page
    private async renderPdfPage(pageNumber: number): Promise<void> {
        if (!this.pdfDocument || !this.container) return;

        try {
            const page = await this.pdfDocument.getPage(pageNumber);
            const canvas = this.container.querySelector('.pdf-preview-canvas') as HTMLCanvasElement;
            const context = canvas.getContext('2d');

            if (!context) return;

            // Get desired viewport (scale based on container width)
            const containerWidth = this.container.querySelector('.image-preview-wrapper')?.clientWidth || 800;
            const viewport = page.getViewport({ scale: 1 });
            const scale = (containerWidth * 0.9) / viewport.width; // 90% of container
            const scaledViewport = page.getViewport({ scale });

            // Set canvas dimensions
            canvas.width = scaledViewport.width;
            canvas.height = scaledViewport.height;

            // Render PDF page
            const renderContext = {
                canvasContext: context,
                viewport: scaledViewport
            };

            await page.render(renderContext).promise;

            // Update dimensions display
            const dimensionsEl = this.container.querySelector('#image-dimensions');
            if (dimensionsEl) {
                dimensionsEl.textContent = `${Math.round(scaledViewport.width)} × ${Math.round(scaledViewport.height)}px`;
            }

            // Update current page display
            const currentPageEl = this.container.querySelector('#current-page');
            if (currentPageEl) currentPageEl.textContent = String(this.currentPage);

            // Apply current zoom and pan
            this.updatePdfTransform();
        } catch (error) {
            console.error('Error rendering PDF page:', error);
        }
    }

    // Navigate to next page
    private async nextPage(): Promise<void> {
        if (this.currentMode !== 'pdf' || !this.pdfDocument) return;
        if (this.currentPage < this.totalPages) {
            this.currentPage++;
            await this.renderPdfPage(this.currentPage);
        }
    }

    // Navigate to previous page
    private async previousPage(): Promise<void> {
        if (this.currentMode !== 'pdf' || !this.pdfDocument) return;
        if (this.currentPage > 1) {
            this.currentPage--;
            await this.renderPdfPage(this.currentPage);
        }
    }

    // Update PDF canvas transform (zoom/pan)
    private updatePdfTransform(): void {
        const canvasElement = this.container?.querySelector('.pdf-preview-canvas') as HTMLCanvasElement;
        if (canvasElement) {
            canvasElement.style.transform = `scale(${this.zoomLevel}) translate(${this.translate.x / this.zoomLevel}px, ${this.translate.y / this.zoomLevel}px)`;
        }
    }

    // Hide image/PDF preview (called by TabManager when switching to text tab)
    hide(): void {
        this.container?.classList.add('hidden');

        // Show the editor container
        if (this.editorToHide) {
            this.editorToHide.classList.remove('hidden');
            this.editorToHide = null;
        }

        // Hide PDF controls
        const pdfControls = this.container?.querySelectorAll('.pdf-controls');
        pdfControls?.forEach(ctrl => (ctrl as HTMLElement).style.display = 'none');

        // Reset mode
        this.currentMode = 'image';
        this.pdfDocument = null;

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
            // Use showInline to display - Default to global editor container for legacy calls
            // This assumes legacy calls happen on the main view
            const editorArea = document.getElementById('editor-area');
            const editorContainer = document.getElementById('editor-container');

            if (editorArea && editorContainer) {
                this.showInline(result.dataUrl, fileName, filePath, result.size || 0, editorArea, editorContainer);
            }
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
        if (this.currentMode === 'image') {
            const imageElement = this.container?.querySelector('.image-preview-img') as HTMLImageElement;
            if (imageElement) {
                imageElement.style.transform = `scale(${this.zoomLevel}) translate(${this.translate.x / this.zoomLevel}px, ${this.translate.y / this.zoomLevel}px)`;
            }
            const imageWrapper = this.container?.querySelector('.image-preview-wrapper') as HTMLElement;
            if (imageWrapper) {
                imageWrapper.style.cursor = this.zoomLevel > 1 ? 'grab' : 'default';
            }
        } else if (this.currentMode === 'pdf') {
            this.updatePdfTransform();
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
