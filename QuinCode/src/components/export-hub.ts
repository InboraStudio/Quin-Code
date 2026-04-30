// Export Hub Component - Floating export button with slide-out panel
// Provides dynamic export options for images and PDFs

export interface ExportOptions {
    type: 'image' | 'pdf';
    sourcePath: string;
    sourceData: string | ArrayBuffer; // base64 for images, ArrayBuffer for PDF
    fileName: string;
    fileSize: number;
    // Image-specific
    width?: number;
    height?: number;
    // PDF-specific
    currentPage?: number;
    totalPages?: number;
}

export interface ExportResult {
    success: boolean;
    outputPath?: string;
    error?: string;
}

interface FormatInfo {
    extension: string;
    name: string;
    mimeType: string;
    popular: boolean;
    lossy?: boolean;
    description: string;
}

export class ExportHub {
    private container: HTMLElement | null = null;
    private resolvePromise: ((value: ExportResult) => void) | null = null;
    private currentOptions: ExportOptions | null = null;
    private boundKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

    // Image formats
    private static readonly IMAGE_FORMATS: FormatInfo[] = [
        { extension: 'png', name: 'PNG', mimeType: 'image/png', popular: true, lossy: false, description: 'Lossless with transparency' },
        { extension: 'jpg', name: 'JPEG', mimeType: 'image/jpeg', popular: true, lossy: true, description: 'Smaller size, great quality' },
        { extension: 'webp', name: 'WebP', mimeType: 'image/webp', popular: true, lossy: true, description: 'Modern, best compression' },
        { extension: 'gif', name: 'GIF', mimeType: 'image/gif', popular: false, lossy: false, description: 'Animation support' },
        { extension: 'bmp', name: 'BMP', mimeType: 'image/bmp', popular: false, lossy: false, description: 'Uncompressed bitmap' },
        { extension: 'ico', name: 'ICO', mimeType: 'image/x-icon', popular: false, lossy: false, description: 'Icon format' },
    ];

    // PDF export formats
    private static readonly PDF_FORMATS: FormatInfo[] = [
        { extension: 'pdf', name: 'PDF', mimeType: 'application/pdf', popular: true, lossy: false, description: 'Extract pages as PDF' },
        { extension: 'png', name: 'PNG', mimeType: 'image/png', popular: true, lossy: false, description: 'Export pages as PNG' },
        { extension: 'jpg', name: 'JPEG', mimeType: 'image/jpeg', popular: false, lossy: true, description: 'Export pages as JPEG' },
    ];

    constructor() {
        // Container created on demand
    }

    init(): void {
        this.createContainer();
    }

    private createContainer(): void {
        if (this.container) return;

        this.container = document.createElement('div');
        this.container.id = 'export-hub';
        this.container.className = 'export-hub hidden';
        this.container.innerHTML = `
            <div class="eh-overlay"></div>
            <div class="eh-panel">
                <div class="eh-header">
                    <div class="eh-header-title">
                        <span class="material-icons eh-header-icon">ios_share</span>
                        <span class="eh-title">Export & Convert</span>
                    </div>
                    <button class="eh-close-btn" title="Close">
                        <span class="material-icons">close</span>
                    </button>
                </div>
                
                <div class="eh-body">
                    <div class="eh-source-info">
                        <span class="material-icons eh-source-icon">insert_drive_file</span>
                        <div class="eh-source-details">
                            <span class="eh-source-name"></span>
                            <span class="eh-source-meta"></span>
                        </div>
                    </div>
                    
                    <div class="eh-section">
                        <div class="eh-section-title">Output Format</div>
                        <div class="eh-formats-grid"></div>
                    </div>
                    
                    <div class="eh-quality-section hidden">
                        <div class="eh-section-title">Quality</div>
                        <div class="eh-quality-control">
                            <input type="range" id="eh-quality-slider" min="10" max="100" value="85" class="eh-slider">
                            <span class="eh-quality-value">85%</span>
                        </div>
                        <div class="eh-quality-hint">Higher quality = larger file size</div>
                    </div>
                    
                    <div class="eh-resize-section hidden">
                        <div class="eh-section-title">Size</div>
                        <div class="eh-resize-options">
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-resize" value="original" checked>
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">Original</span>
                                    <span class="eh-option-desc eh-original-size">-</span>
                                </span>
                            </label>
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-resize" value="50">
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">50%</span>
                                    <span class="eh-option-desc eh-50-size">-</span>
                                </span>
                            </label>
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-resize" value="25">
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">25%</span>
                                    <span class="eh-option-desc eh-25-size">-</span>
                                </span>
                            </label>
                            <label class="eh-radio-option eh-custom-option">
                                <input type="radio" name="eh-resize" value="custom">
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">Custom</span>
                                    <div class="eh-custom-size">
                                        <input type="number" id="eh-custom-width" placeholder="Width" min="1">
                                        <span>×</span>
                                        <input type="number" id="eh-custom-height" placeholder="Height" min="1">
                                    </div>
                                </span>
                            </label>
                        </div>
                    </div>
                    
                    <div class="eh-pdf-section hidden">
                        <div class="eh-section-title">Pages</div>
                        <div class="eh-pdf-options">
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-pages" value="all" checked>
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">All pages</span>
                                    <span class="eh-option-desc eh-all-pages">-</span>
                                </span>
                            </label>
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-pages" value="current">
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">Current page</span>
                                    <span class="eh-option-desc eh-current-page">-</span>
                                </span>
                            </label>
                            <label class="eh-radio-option eh-custom-option">
                                <input type="radio" name="eh-pages" value="custom">
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">Custom range</span>
                                    <input type="text" id="eh-custom-pages" placeholder="e.g., 1-5, 8, 10" class="eh-custom-input">
                                </span>
                            </label>
                        </div>
                        
                        <div class="eh-pdf-image-options hidden">
                            <div class="eh-section-title">Image Export Settings</div>
                            <div class="eh-dpi-control">
                                <label>DPI:</label>
                                <select id="eh-dpi-select" class="eh-select">
                                    <option value="72">72 (Screen)</option>
                                    <option value="150" selected>150 (Default)</option>
                                    <option value="300">300 (Print)</option>
                                    <option value="600">600 (High Quality)</option>
                                </select>
                            </div>
                        </div>
                    </div>
                    
                    <div class="eh-output-section">
                        <div class="eh-section-title">Output Options</div>
                        <div class="eh-output-options">
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-output-type" value="copy" checked>
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">Create a copy</span>
                                    <span class="eh-option-desc">Keep original file, save as new</span>
                                </span>
                            </label>
                            <label class="eh-radio-option">
                                <input type="radio" name="eh-output-type" value="replace">
                                <span class="eh-radio-custom"></span>
                                <span class="eh-option-label">
                                    <span class="eh-option-title">Replace original</span>
                                    <span class="eh-option-desc">Delete original and save converted file</span>
                                </span>
                            </label>
                        </div>
                    </div>
                </div>
                
                <div class="eh-footer">
                    <button class="eh-btn eh-btn-cancel">Cancel</button>
                    <button class="eh-btn eh-btn-export" disabled>
                        <span class="material-icons">ios_share</span>
                        Export
                    </button>
                </div>
                
                <div class="eh-progress hidden">
                    <div class="eh-progress-bar">
                        <div class="eh-progress-fill"></div>
                    </div>
                    <span class="eh-progress-text">Exporting...</span>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const overlay = this.container.querySelector('.eh-overlay');
        const closeBtn = this.container.querySelector('.eh-close-btn');
        const cancelBtn = this.container.querySelector('.eh-btn-cancel');
        const exportBtn = this.container.querySelector('.eh-btn-export');
        const qualitySlider = this.container.querySelector('#eh-quality-slider') as HTMLInputElement;

        overlay?.addEventListener('click', () => this.close());
        closeBtn?.addEventListener('click', () => this.close());
        cancelBtn?.addEventListener('click', () => this.close());
        exportBtn?.addEventListener('click', () => this.performExport());

        // Quality slider
        qualitySlider?.addEventListener('input', (e) => {
            const value = (e.target as HTMLInputElement).value;
            const valueDisplay = this.container?.querySelector('.eh-quality-value');
            if (valueDisplay) valueDisplay.textContent = `${value}%`;
        });

        // Custom size inputs - auto-select custom radio when typing
        const customWidthInput = this.container.querySelector('#eh-custom-width') as HTMLInputElement;
        const customHeightInput = this.container.querySelector('#eh-custom-height') as HTMLInputElement;
        const customRadio = this.container.querySelector('input[name="eh-resize"][value="custom"]') as HTMLInputElement;

        customWidthInput?.addEventListener('focus', () => {
            if (customRadio) customRadio.checked = true;
        });
        customHeightInput?.addEventListener('focus', () => {
            if (customRadio) customRadio.checked = true;
        });

        // Custom pages input - auto-select custom radio when typing
        const customPagesInput = this.container.querySelector('#eh-custom-pages') as HTMLInputElement;
        const customPagesRadio = this.container.querySelector('input[name="eh-pages"][value="custom"]') as HTMLInputElement;

        customPagesInput?.addEventListener('focus', () => {
            if (customPagesRadio) customPagesRadio.checked = true;
        });
    }

    private getFormats(type: 'image' | 'pdf'): FormatInfo[] {
        return type === 'image' ? ExportHub.IMAGE_FORMATS : ExportHub.PDF_FORMATS;
    }

    private renderFormats(formats: FormatInfo[], currentExt: string): void {
        const grid = this.container?.querySelector('.eh-formats-grid');
        if (!grid) return;

        // Sort: popular first, then alphabetically
        const sortedFormats = [...formats].sort((a, b) => {
            if (a.popular && !b.popular) return -1;
            if (!a.popular && b.popular) return 1;
            return a.name.localeCompare(b.name);
        });

        grid.innerHTML = sortedFormats.map(format => {
            const isDisabled = format.extension === currentExt;
            return `
                <div class="eh-format-card ${isDisabled ? 'disabled' : ''}" 
                     data-format="${format.extension}"
                     data-mime="${format.mimeType}"
                     data-lossy="${format.lossy || false}">
                    <div class="eh-format-header">
                        <span class="eh-format-name">.${format.extension.toUpperCase()}</span>
                        ${format.popular ? '<span class="eh-format-badge">Popular</span>' : ''}
                    </div>
                    <div class="eh-format-desc">${format.description}</div>
                    ${isDisabled ? '<div class="eh-format-current">Current format</div>' : ''}
                </div>
            `;
        }).join('');

        // Add click handlers
        grid.querySelectorAll('.eh-format-card:not(.disabled)').forEach(card => {
            card.addEventListener('click', () => this.selectFormat(card as HTMLElement));
        });
    }

    private selectFormat(card: HTMLElement): void {
        // Remove previous selection
        this.container?.querySelectorAll('.eh-format-card.selected').forEach(el => {
            el.classList.remove('selected');
        });

        // Add selection
        card.classList.add('selected');

        // Enable export button
        const exportBtn = this.container?.querySelector('.eh-btn-export') as HTMLButtonElement;
        if (exportBtn) exportBtn.disabled = false;

        // Show/hide quality slider based on lossy format
        const isLossy = card.dataset.lossy === 'true';
        const qualitySection = this.container?.querySelector('.eh-quality-section');
        if (qualitySection) {
            qualitySection.classList.toggle('hidden', !isLossy);
        }

        // For PDFs, show/hide image export options
        if (this.currentOptions?.type === 'pdf') {
            const format = card.dataset.format;
            const pdfImageOptions = this.container?.querySelector('.eh-pdf-image-options');
            if (pdfImageOptions) {
                pdfImageOptions.classList.toggle('hidden', format === 'pdf');
            }
        }
    }

    /**
     * Show the export hub panel
     */
    showModal(options: ExportOptions): Promise<ExportResult> {
        return new Promise((resolve) => {
            this.resolvePromise = resolve;
            this.currentOptions = options;

            if (!this.container) {
                this.createContainer();
            }

            // Update source info
            const sourceIcon = this.container!.querySelector('.eh-source-icon');
            const sourceName = this.container!.querySelector('.eh-source-name');
            const sourceMeta = this.container!.querySelector('.eh-source-meta');

            if (sourceIcon) {
                sourceIcon.textContent = options.type === 'image' ? 'image' : 'picture_as_pdf';
            }
            if (sourceName) sourceName.textContent = options.fileName;
            if (sourceMeta) {
                const ext = options.fileName.split('.').pop()?.toUpperCase() || 'Unknown';
                const sizeStr = this.formatFileSize(options.fileSize);

                if (options.type === 'image' && options.width && options.height) {
                    sourceMeta.textContent = `${options.width} × ${options.height} • ${sizeStr}`;
                } else if (options.type === 'pdf' && options.totalPages) {
                    sourceMeta.textContent = `${options.totalPages} pages • ${sizeStr}`;
                } else {
                    sourceMeta.textContent = `${ext} • ${sizeStr}`;
                }
            }

            // Render format cards
            const currentExt = options.fileName.split('.').pop()?.toLowerCase() || '';
            this.renderFormats(this.getFormats(options.type), currentExt);

            // Show/hide sections based on type
            const resizeSection = this.container!.querySelector('.eh-resize-section');
            const pdfSection = this.container!.querySelector('.eh-pdf-section');

            if (options.type === 'image') {
                resizeSection?.classList.remove('hidden');
                pdfSection?.classList.add('hidden');

                // Update resize labels
                if (options.width && options.height) {
                    const originalSize = this.container!.querySelector('.eh-original-size');
                    const size50 = this.container!.querySelector('.eh-50-size');
                    const size25 = this.container!.querySelector('.eh-25-size');

                    if (originalSize) originalSize.textContent = `${options.width} × ${options.height}`;
                    if (size50) size50.textContent = `${Math.round(options.width * 0.5)} × ${Math.round(options.height * 0.5)}`;
                    if (size25) size25.textContent = `${Math.round(options.width * 0.25)} × ${Math.round(options.height * 0.25)}`;
                }
            } else {
                resizeSection?.classList.add('hidden');
                pdfSection?.classList.remove('hidden');

                // Update PDF labels
                const allPages = this.container!.querySelector('.eh-all-pages');
                const currentPage = this.container!.querySelector('.eh-current-page');

                if (allPages && options.totalPages) {
                    allPages.textContent = `${options.totalPages} pages`;
                }
                if (currentPage && options.currentPage) {
                    currentPage.textContent = `Page ${options.currentPage}`;
                }
            }

            // Reset UI state
            const qualitySection = this.container!.querySelector('.eh-quality-section');
            const exportBtn = this.container!.querySelector('.eh-btn-export') as HTMLButtonElement;
            const progressSection = this.container!.querySelector('.eh-progress');

            if (qualitySection) qualitySection.classList.add('hidden');
            if (exportBtn) exportBtn.disabled = true;
            if (progressSection) progressSection.classList.add('hidden');

            // Show panel
            this.container!.classList.remove('hidden');
            setTimeout(() => {
                this.container!.classList.add('active');
            }, 10);

            // Keyboard handler
            this.boundKeydownHandler = (e: KeyboardEvent) => {
                if (e.key === 'Escape') this.close();
            };
            document.addEventListener('keydown', this.boundKeydownHandler);
        });
    }

    private async performExport(): Promise<void> {
        if (!this.currentOptions || !this.container) return;

        const selectedCard = this.container.querySelector('.eh-format-card.selected') as HTMLElement;
        if (!selectedCard) return;

        const targetFormat = selectedCard.dataset.format!;
        const targetMime = selectedCard.dataset.mime!;
        const isLossy = selectedCard.dataset.lossy === 'true';
        const quality = isLossy ? parseInt((this.container.querySelector('#eh-quality-slider') as HTMLInputElement).value) / 100 : 1;
        const createCopy = (this.container.querySelector('input[name="eh-output-type"]:checked') as HTMLInputElement).value === 'copy';

        // Show progress
        const progressSection = this.container.querySelector('.eh-progress');
        const exportBtn = this.container.querySelector('.eh-btn-export') as HTMLButtonElement;
        if (progressSection) progressSection.classList.remove('hidden');
        if (exportBtn) exportBtn.disabled = true;

        try {
            let convertedBlob: Blob | null = null;

            if (this.currentOptions.type === 'image') {
                // Get resize option
                const resizeOption = (this.container.querySelector('input[name="eh-resize"]:checked') as HTMLInputElement).value;
                let targetWidth = this.currentOptions.width!;
                let targetHeight = this.currentOptions.height!;

                if (resizeOption === '50') {
                    targetWidth = Math.round(targetWidth * 0.5);
                    targetHeight = Math.round(targetHeight * 0.5);
                } else if (resizeOption === '25') {
                    targetWidth = Math.round(targetWidth * 0.25);
                    targetHeight = Math.round(targetHeight * 0.25);
                } else if (resizeOption === 'custom') {
                    const customWidth = parseInt((this.container.querySelector('#eh-custom-width') as HTMLInputElement).value);
                    const customHeight = parseInt((this.container.querySelector('#eh-custom-height') as HTMLInputElement).value);
                    if (customWidth > 0) targetWidth = customWidth;
                    if (customHeight > 0) targetHeight = customHeight;
                }

                convertedBlob = await this.convertImage(
                    this.currentOptions.sourceData as string,
                    targetMime,
                    quality,
                    targetWidth,
                    targetHeight
                );
            } else if (this.currentOptions.type === 'pdf') {
                // PDF export logic would go here
                // For now, throw an error
                throw new Error('PDF export is not yet implemented');
            }

            if (convertedBlob) {
                // Generate output filename
                const baseName = this.currentOptions.fileName.replace(/\.[^.]+$/, '');
                const outputName = createCopy ? `${baseName}_exported.${targetFormat}` : `${baseName}.${targetFormat}`;

                // Get output directory from source path
                const pathParts = this.currentOptions.sourcePath.replace(/\\/g, '/').split('/');
                pathParts.pop(); // Remove filename
                const outputDir = pathParts.join('/');
                const outputPath = `${outputDir}/${outputName}`;

                // Convert blob to ArrayBuffer and save
                const arrayBuffer = await convertedBlob.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);

                // Use Electron API to save file
                const result = await window.electronAPI.writeBinary(outputPath, Array.from(uint8Array));

                if (result.success) {
                    // If replacing original, delete the old file
                    if (!createCopy && this.currentOptions.sourcePath !== outputPath) {
                        await window.electronAPI.deleteFile(this.currentOptions.sourcePath);
                    }

                    this.resolvePromise?.({
                        success: true,
                        outputPath: outputPath
                    });
                    this.close();
                } else {
                    throw new Error(result.error || 'Failed to save file');
                }
            } else {
                throw new Error('Export failed');
            }

        } catch (error) {
            console.error('Export error:', error);
            this.resolvePromise?.({
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error'
            });

            // Show error in UI
            const progressText = this.container.querySelector('.eh-progress-text');
            if (progressText) {
                progressText.textContent = `Error: ${error instanceof Error ? error.message : 'Export failed'}`;
                progressText.classList.add('eh-error');
            }

            // Re-enable button after error
            if (exportBtn) exportBtn.disabled = false;
        }
    }

    /**
     * Convert and resize image using Canvas API
     */
    private async convertImage(dataUrl: string, targetMime: string, quality: number, width: number, height: number): Promise<Blob> {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Could not get canvas context'));
                    return;
                }

                // Draw image with white background for formats without transparency
                if (targetMime === 'image/jpeg') {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                }

                // Draw resized image
                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob(
                    (blob) => {
                        if (blob) {
                            resolve(blob);
                        } else {
                            reject(new Error('Failed to create blob'));
                        }
                    },
                    targetMime,
                    quality
                );
            };
            img.onerror = () => reject(new Error('Failed to load image'));
            img.src = dataUrl;
        });
    }

    private formatFileSize(bytes: number): string {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
    }

    private close(): void {
        if (this.container) {
            this.container.classList.remove('active');
            setTimeout(() => {
                this.container?.classList.add('hidden');
            }, 300);
        }

        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
            this.boundKeydownHandler = null;
        }

        // If closing without export, resolve with cancelled
        if (this.resolvePromise) {
            this.resolvePromise({ success: false, error: 'Cancelled' });
            this.resolvePromise = null;
        }

        this.currentOptions = null;
    }

    dispose(): void {
        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
        }
        if (this.container) {
            this.container.remove();
            this.container = null;
        }
    }
}
