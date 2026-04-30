// Background Remover Component - AI-powered background removal using @imgly/background-removal
// Runs entirely in-browser using WebAssembly for privacy and speed

import { removeBackground, Config } from '@imgly/background-removal';

export interface BackgroundRemovalSettings {
    quality: 'low' | 'medium' | 'high';
    outputFormat: 'png' | 'webp';
    autoPreview: boolean;
}

export interface RemovalResult {
    success: boolean;
    outputPath?: string;
    blob?: Blob;
    error?: string;
}

export class BackgroundRemover {
    private container: HTMLElement | null = null;
    private resolvePromise: ((value: RemovalResult) => void) | null = null;
    private boundKeydownHandler: ((e: KeyboardEvent) => void) | null = null;
    private currentImageData: string | null = null;
    private currentFilePath: string | null = null;
    private processedBlob: Blob | null = null;
    private isProcessing: boolean = false;
    private settings: BackgroundRemovalSettings = {
        quality: 'medium',
        outputFormat: 'png',
        autoPreview: true
    };

    constructor() {
        // Container created on demand
    }

    init(): void {
        this.createContainer();
    }

    setSettings(settings: Partial<BackgroundRemovalSettings>): void {
        this.settings = { ...this.settings, ...settings };
    }

    getSettings(): BackgroundRemovalSettings {
        return { ...this.settings };
    }

    private createContainer(): void {
        if (this.container) return;

        this.container = document.createElement('div');
        this.container.id = 'background-remover';
        this.container.className = 'bg-remover hidden';
        this.container.innerHTML = `
            <div class="bgr-overlay"></div>
            <div class="bgr-modal">
                <div class="bgr-header">
                    <div class="bgr-header-title">
                        <span class="material-icons bgr-header-icon">auto_fix_high</span>
                        <span class="bgr-title">Remove Background</span>
                    </div>
                    <button class="bgr-close-btn" title="Close">
                        <span class="material-icons">close</span>
                    </button>
                </div>
                
                <div class="bgr-body">
                    <div class="bgr-preview-container">
                        <div class="bgr-preview-panel">
                            <div class="bgr-preview-label">Original</div>
                            <div class="bgr-preview-image original">
                                <img id="bgr-original-img" src="" alt="Original">
                            </div>
                        </div>
                        <div class="bgr-preview-panel">
                            <div class="bgr-preview-label">Result</div>
                            <div class="bgr-preview-image result checkerboard">
                                <img id="bgr-result-img" src="" alt="Result" style="display: none;">
                                <div class="bgr-placeholder" id="bgr-placeholder">
                                    <span class="material-icons">image</span>
                                    <span>Click "Remove Background" to process</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <div class="bgr-controls">
                        <div class="bgr-control-group">
                            <label class="bgr-label">Quality</label>
                            <select id="bgr-quality" class="bgr-select">
                                <option value="low">Low (Faster)</option>
                                <option value="medium" selected>Medium (Balanced)</option>
                                <option value="high">High (Best Quality)</option>
                            </select>
                        </div>
                        
                        <div class="bgr-control-group">
                            <label class="bgr-label">Output Format</label>
                            <select id="bgr-format" class="bgr-select">
                                <option value="png" selected>PNG (Transparency)</option>
                                <option value="webp">WebP (Smaller Size)</option>
                            </select>
                        </div>
                    </div>
                    
                    <div class="bgr-progress hidden" id="bgr-progress">
                        <div class="bgr-progress-bar">
                            <div class="bgr-progress-fill" id="bgr-progress-fill"></div>
                        </div>
                        <span class="bgr-progress-text" id="bgr-progress-text">Loading AI model...</span>
                    </div>
                </div>
                
                <div class="bgr-footer">
                    <button class="bgr-btn bgr-btn-secondary" id="bgr-cancel">Cancel</button>
                    <button class="bgr-btn bgr-btn-primary" id="bgr-process">
                        <span class="material-icons">auto_fix_high</span>
                        Remove Background
                    </button>
                    <button class="bgr-btn bgr-btn-success hidden" id="bgr-save">
                        <span class="material-icons">save</span>
                        Save Result
                    </button>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const overlay = this.container.querySelector('.bgr-overlay');
        const closeBtn = this.container.querySelector('.bgr-close-btn');
        const cancelBtn = this.container.querySelector('#bgr-cancel');
        const processBtn = this.container.querySelector('#bgr-process');
        const saveBtn = this.container.querySelector('#bgr-save');
        const qualitySelect = this.container.querySelector('#bgr-quality') as HTMLSelectElement;
        const formatSelect = this.container.querySelector('#bgr-format') as HTMLSelectElement;

        overlay?.addEventListener('click', () => this.close());
        closeBtn?.addEventListener('click', () => this.close());
        cancelBtn?.addEventListener('click', () => this.close());
        processBtn?.addEventListener('click', () => this.processImage());
        saveBtn?.addEventListener('click', () => this.saveResult());

        // Settings changes
        qualitySelect?.addEventListener('change', () => {
            this.settings.quality = qualitySelect.value as 'low' | 'medium' | 'high';
        });

        formatSelect?.addEventListener('change', () => {
            this.settings.outputFormat = formatSelect.value as 'png' | 'webp';
        });
    }

    /**
     * Show the background remover modal
     */
    showModal(imageData: string, filePath: string): Promise<RemovalResult> {
        return new Promise((resolve) => {
            this.resolvePromise = resolve;
            this.currentImageData = imageData;
            this.currentFilePath = filePath;
            this.processedBlob = null;

            if (!this.container) {
                this.createContainer();
            }

            // Set original image
            const originalImg = this.container!.querySelector('#bgr-original-img') as HTMLImageElement;
            const resultImg = this.container!.querySelector('#bgr-result-img') as HTMLImageElement;
            const placeholder = this.container!.querySelector('#bgr-placeholder') as HTMLElement;
            const saveBtn = this.container!.querySelector('#bgr-save') as HTMLButtonElement;
            const processBtn = this.container!.querySelector('#bgr-process') as HTMLButtonElement;
            const progress = this.container!.querySelector('#bgr-progress') as HTMLElement;

            if (originalImg) originalImg.src = imageData;
            if (resultImg) {
                resultImg.style.display = 'none';
                resultImg.src = '';
            }
            if (placeholder) placeholder.style.display = 'flex';
            if (saveBtn) saveBtn.classList.add('hidden');
            if (processBtn) {
                processBtn.classList.remove('hidden');
                processBtn.disabled = false;
            }
            if (progress) progress.classList.add('hidden');

            // Apply current settings to UI
            const qualitySelect = this.container!.querySelector('#bgr-quality') as HTMLSelectElement;
            const formatSelect = this.container!.querySelector('#bgr-format') as HTMLSelectElement;
            if (qualitySelect) qualitySelect.value = this.settings.quality;
            if (formatSelect) formatSelect.value = this.settings.outputFormat;

            // Show modal
            this.container!.classList.remove('hidden');

            // Keyboard handler
            this.boundKeydownHandler = (e: KeyboardEvent) => {
                if (e.key === 'Escape' && !this.isProcessing) this.close();
            };
            document.addEventListener('keydown', this.boundKeydownHandler);

            // Auto-process if enabled
            if (this.settings.autoPreview) {
                setTimeout(() => this.processImage(), 500);
            }
        });
    }

    private async processImage(): Promise<void> {
        if (!this.currentImageData || !this.container || this.isProcessing) return;

        this.isProcessing = true;

        const processBtn = this.container.querySelector('#bgr-process') as HTMLButtonElement;
        const saveBtn = this.container.querySelector('#bgr-save') as HTMLButtonElement;
        const progress = this.container.querySelector('#bgr-progress') as HTMLElement;
        const progressFill = this.container.querySelector('#bgr-progress-fill') as HTMLElement;
        const progressText = this.container.querySelector('#bgr-progress-text') as HTMLElement;
        const resultImg = this.container.querySelector('#bgr-result-img') as HTMLImageElement;
        const placeholder = this.container.querySelector('#bgr-placeholder') as HTMLElement;

        // Show progress
        if (processBtn) processBtn.disabled = true;
        if (progress) progress.classList.remove('hidden');
        if (progressFill) progressFill.style.width = '0%';
        if (progressText) progressText.textContent = 'Loading AI model...';

        try {
            // Configure based on quality setting
            const config: Config = {
                progress: (key: string, current: number, total: number) => {
                    const percent = Math.round((current / total) * 100);
                    if (progressFill) progressFill.style.width = `${percent}%`;

                    if (key.includes('fetch')) {
                        if (progressText) progressText.textContent = `Downloading model... ${percent}%`;
                    } else if (key.includes('inference')) {
                        if (progressText) progressText.textContent = `Processing image... ${percent}%`;
                    } else {
                        if (progressText) progressText.textContent = `${key}... ${percent}%`;
                    }
                },
                output: {
                    format: this.settings.outputFormat === 'webp' ? 'image/webp' : 'image/png',
                    quality: this.settings.quality === 'high' ? 0.95 : this.settings.quality === 'medium' ? 0.85 : 0.7
                }
            };

            // Convert data URL to blob for processing
            const response = await fetch(this.currentImageData);
            const inputBlob = await response.blob();

            // Process with AI
            if (progressText) progressText.textContent = 'Processing with AI...';
            const resultBlob = await removeBackground(inputBlob, config);

            this.processedBlob = resultBlob;

            // Display result
            const resultUrl = URL.createObjectURL(resultBlob);
            if (resultImg) {
                resultImg.src = resultUrl;
                resultImg.style.display = 'block';
            }
            if (placeholder) placeholder.style.display = 'none';
            if (progressText) progressText.textContent = 'Done!';
            if (progressFill) progressFill.style.width = '100%';

            // Show save button
            if (saveBtn) saveBtn.classList.remove('hidden');
            if (processBtn) processBtn.classList.add('hidden');

            setTimeout(() => {
                if (progress) progress.classList.add('hidden');
            }, 1000);

        } catch (error) {
            console.error('Background removal failed:', error);
            if (progressText) {
                progressText.textContent = `Error: ${error instanceof Error ? error.message : 'Processing failed'}`;
                progressText.classList.add('bgr-error');
            }
            if (processBtn) processBtn.disabled = false;
        } finally {
            this.isProcessing = false;
        }
    }

    private async saveResult(): Promise<void> {
        if (!this.processedBlob || !this.currentFilePath) return;

        try {
            // Generate output filename
            const baseName = this.currentFilePath.replace(/\.[^.]+$/, '');
            const ext = this.settings.outputFormat;
            const outputPath = `${baseName}_nobg.${ext}`;

            // Convert blob to array buffer
            const arrayBuffer = await this.processedBlob.arrayBuffer();
            const uint8Array = new Uint8Array(arrayBuffer);

            // Save using Electron API
            const result = await window.electronAPI.writeBinary(outputPath, Array.from(uint8Array));

            if (result.success) {
                this.resolvePromise?.({
                    success: true,
                    outputPath: outputPath,
                    blob: this.processedBlob
                });
                this.close();
            } else {
                throw new Error(result.error || 'Failed to save file');
            }

        } catch (error) {
            console.error('Save failed:', error);
            const progressText = this.container?.querySelector('#bgr-progress-text') as HTMLElement;
            const progress = this.container?.querySelector('#bgr-progress') as HTMLElement;

            if (progress) progress.classList.remove('hidden');
            if (progressText) {
                progressText.textContent = `Save error: ${error instanceof Error ? error.message : 'Unknown error'}`;
                progressText.classList.add('bgr-error');
            }
        }
    }

    private close(): void {
        if (this.isProcessing) return;

        if (this.container) {
            this.container.classList.add('hidden');
        }

        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
            this.boundKeydownHandler = null;
        }

        // Clean up
        if (this.resolvePromise) {
            this.resolvePromise({ success: false, error: 'Cancelled' });
            this.resolvePromise = null;
        }

        this.currentImageData = null;
        this.currentFilePath = null;
        this.processedBlob = null;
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
