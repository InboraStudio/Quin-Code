// Format Converter Component - Convert images, audio, and PDFs to different formats
// Premium modal UI with popular formats prioritized

export interface ConversionOptions {
    sourceType: 'image' | 'audio' | 'pdf';
    sourcePath: string;
    sourceData: ArrayBuffer | string;  // base64 for images, ArrayBuffer for audio/pdf
    fileName: string;
}

export interface ConversionResult {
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

export class FormatConverter {
    private container: HTMLElement | null = null;
    private resolvePromise: ((value: ConversionResult) => void) | null = null;
    private currentOptions: ConversionOptions | null = null;
    private boundKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

    // Image formats with popular ones first
    private static readonly IMAGE_FORMATS: FormatInfo[] = [
        { extension: 'png', name: 'PNG', mimeType: 'image/png', popular: true, lossy: false, description: 'Lossless with transparency' },
        { extension: 'jpg', name: 'JPEG', mimeType: 'image/jpeg', popular: true, lossy: true, description: 'Smaller size, no transparency' },
        { extension: 'webp', name: 'WebP', mimeType: 'image/webp', popular: true, lossy: true, description: 'Modern format, best compression' },
        { extension: 'gif', name: 'GIF', mimeType: 'image/gif', popular: false, lossy: false, description: 'Animation support, 256 colors' },
        { extension: 'bmp', name: 'BMP', mimeType: 'image/bmp', popular: false, lossy: false, description: 'Uncompressed bitmap' },
        { extension: 'ico', name: 'ICO', mimeType: 'image/x-icon', popular: false, lossy: false, description: 'Windows icon format' },
    ];

    // Audio formats with popular ones first
    private static readonly AUDIO_FORMATS: FormatInfo[] = [
        { extension: 'mp3', name: 'MP3', mimeType: 'audio/mpeg', popular: true, lossy: true, description: 'Universal compatibility' },
        { extension: 'wav', name: 'WAV', mimeType: 'audio/wav', popular: true, lossy: false, description: 'Lossless, larger files' },
        { extension: 'ogg', name: 'OGG', mimeType: 'audio/ogg', popular: true, lossy: true, description: 'Open source, good quality' },
        { extension: 'webm', name: 'WebM Audio', mimeType: 'audio/webm', popular: false, lossy: true, description: 'Web optimized' },
        { extension: 'flac', name: 'FLAC', mimeType: 'audio/flac', popular: false, lossy: false, description: 'Lossless compression' },
        { extension: 'm4a', name: 'M4A', mimeType: 'audio/mp4', popular: false, lossy: true, description: 'Apple ecosystem' },
    ];

    // PDF export formats
    private static readonly PDF_FORMATS: FormatInfo[] = [
        { extension: 'png', name: 'PNG Images', mimeType: 'image/png', popular: true, lossy: false, description: 'Export pages as PNG' },
        { extension: 'jpg', name: 'JPEG Images', mimeType: 'image/jpeg', popular: false, lossy: true, description: 'Export pages as JPEG' },
        { extension: 'txt', name: 'Text', mimeType: 'text/plain', popular: false, lossy: false, description: 'Extract text content' },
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
        this.container.id = 'format-converter';
        this.container.className = 'format-converter hidden';
        this.container.innerHTML = `
            <div class="fc-overlay"></div>
            <div class="fc-modal">
                <div class="fc-header">
                    <div class="fc-header-title">
                        <span class="material-icons fc-header-icon">transform</span>
                        <span class="fc-title">Convert Format</span>
                    </div>
                    <button class="fc-close-btn" title="Close">
                        <span class="material-icons">close</span>
                    </button>
                </div>
                
                <div class="fc-body">
                    <div class="fc-source-info">
                        <span class="material-icons fc-source-icon">insert_drive_file</span>
                        <div class="fc-source-details">
                            <span class="fc-source-name"></span>
                            <span class="fc-source-type"></span>
                        </div>
                    </div>
                    
                    <div class="fc-section">
                        <div class="fc-section-title">Select Output Format</div>
                        <div class="fc-formats-grid"></div>
                    </div>
                    
                    <div class="fc-quality-section hidden">
                        <div class="fc-section-title">Quality</div>
                        <div class="fc-quality-control">
                            <input type="range" id="fc-quality-slider" min="10" max="100" value="85" class="fc-slider">
                            <span class="fc-quality-value">85%</span>
                        </div>
                        <div class="fc-quality-hint">Higher quality = larger file size</div>
                    </div>
                    
                    <div class="fc-options-section">
                        <div class="fc-section-title">Output Options</div>
                        <div class="fc-option-row">
                            <label class="fc-radio-option">
                                <input type="radio" name="fc-output-type" value="copy" checked>
                                <span class="fc-radio-custom"></span>
                                <span class="fc-option-label">
                                    <span class="fc-option-title">Create a copy</span>
                                    <span class="fc-option-desc">Keep original file, save as new</span>
                                </span>
                            </label>
                        </div>
                        <div class="fc-option-row">
                            <label class="fc-radio-option">
                                <input type="radio" name="fc-output-type" value="replace">
                                <span class="fc-radio-custom"></span>
                                <span class="fc-option-label">
                                    <span class="fc-option-title">Replace original</span>
                                    <span class="fc-option-desc">Delete original and save converted file</span>
                                </span>
                            </label>
                        </div>
                    </div>
                </div>
                
                <div class="fc-footer">
                    <button class="fc-btn fc-btn-cancel">Cancel</button>
                    <button class="fc-btn fc-btn-convert" disabled>
                        <span class="material-icons">autorenew</span>
                        Convert
                    </button>
                </div>
                
                <div class="fc-progress hidden">
                    <div class="fc-progress-bar">
                        <div class="fc-progress-fill"></div>
                    </div>
                    <span class="fc-progress-text">Converting...</span>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const overlay = this.container.querySelector('.fc-overlay');
        const closeBtn = this.container.querySelector('.fc-close-btn');
        const cancelBtn = this.container.querySelector('.fc-btn-cancel');
        const convertBtn = this.container.querySelector('.fc-btn-convert');
        const qualitySlider = this.container.querySelector('#fc-quality-slider') as HTMLInputElement;

        overlay?.addEventListener('click', () => this.close());
        closeBtn?.addEventListener('click', () => this.close());
        cancelBtn?.addEventListener('click', () => this.close());
        convertBtn?.addEventListener('click', () => this.performConversion());

        // Quality slider
        qualitySlider?.addEventListener('input', (e) => {
            const value = (e.target as HTMLInputElement).value;
            const valueDisplay = this.container?.querySelector('.fc-quality-value');
            if (valueDisplay) valueDisplay.textContent = `${value}%`;
        });
    }

    private getFormats(type: 'image' | 'audio' | 'pdf'): FormatInfo[] {
        switch (type) {
            case 'image': return FormatConverter.IMAGE_FORMATS;
            case 'audio': return FormatConverter.AUDIO_FORMATS;
            case 'pdf': return FormatConverter.PDF_FORMATS;
        }
    }

    private renderFormats(formats: FormatInfo[], currentExt: string): void {
        const grid = this.container?.querySelector('.fc-formats-grid');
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
                <div class="fc-format-card ${isDisabled ? 'disabled' : ''}" 
                     data-format="${format.extension}"
                     data-mime="${format.mimeType}"
                     data-lossy="${format.lossy || false}">
                    <div class="fc-format-header">
                        <span class="fc-format-name">.${format.extension.toUpperCase()}</span>
                        ${format.popular ? '<span class="fc-format-badge">Popular</span>' : ''}
                    </div>
                    <div class="fc-format-desc">${format.description}</div>
                    ${isDisabled ? '<div class="fc-format-current">Current format</div>' : ''}
                </div>
            `;
        }).join('');

        // Add click handlers
        grid.querySelectorAll('.fc-format-card:not(.disabled)').forEach(card => {
            card.addEventListener('click', () => this.selectFormat(card as HTMLElement));
        });
    }

    private selectFormat(card: HTMLElement): void {
        // Remove previous selection
        this.container?.querySelectorAll('.fc-format-card.selected').forEach(el => {
            el.classList.remove('selected');
        });

        // Add selection
        card.classList.add('selected');

        // Enable convert button
        const convertBtn = this.container?.querySelector('.fc-btn-convert') as HTMLButtonElement;
        if (convertBtn) convertBtn.disabled = false;

        // Show/hide quality slider based on lossy format
        const isLossy = card.dataset.lossy === 'true';
        const qualitySection = this.container?.querySelector('.fc-quality-section');
        if (qualitySection) {
            qualitySection.classList.toggle('hidden', !isLossy);
        }
    }

    /**
     * Show the format converter modal
     */
    showModal(options: ConversionOptions): Promise<ConversionResult> {
        return new Promise((resolve) => {
            this.resolvePromise = resolve;
            this.currentOptions = options;

            if (!this.container) {
                this.createContainer();
            }

            // Update source info
            const sourceIcon = this.container!.querySelector('.fc-source-icon');
            const sourceName = this.container!.querySelector('.fc-source-name');
            const sourceType = this.container!.querySelector('.fc-source-type');

            if (sourceIcon) {
                sourceIcon.textContent = options.sourceType === 'image' ? 'image' :
                    options.sourceType === 'audio' ? 'audiotrack' : 'picture_as_pdf';
            }
            if (sourceName) sourceName.textContent = options.fileName;
            if (sourceType) {
                const ext = options.fileName.split('.').pop()?.toUpperCase() || 'Unknown';
                sourceType.textContent = `${options.sourceType.charAt(0).toUpperCase() + options.sourceType.slice(1)} • ${ext}`;
            }

            // Render format cards
            const currentExt = options.fileName.split('.').pop()?.toLowerCase() || '';
            this.renderFormats(this.getFormats(options.sourceType), currentExt);

            // Reset UI state
            const qualitySection = this.container!.querySelector('.fc-quality-section');
            const convertBtn = this.container!.querySelector('.fc-btn-convert') as HTMLButtonElement;
            const progressSection = this.container!.querySelector('.fc-progress');

            if (qualitySection) qualitySection.classList.add('hidden');
            if (convertBtn) convertBtn.disabled = true;
            if (progressSection) progressSection.classList.add('hidden');

            // Show modal
            this.container!.classList.remove('hidden');

            // Keyboard handler
            this.boundKeydownHandler = (e: KeyboardEvent) => {
                if (e.key === 'Escape') this.close();
            };
            document.addEventListener('keydown', this.boundKeydownHandler);
        });
    }

    private async performConversion(): Promise<void> {
        if (!this.currentOptions || !this.container) return;

        const selectedCard = this.container.querySelector('.fc-format-card.selected') as HTMLElement;
        if (!selectedCard) return;

        const targetFormat = selectedCard.dataset.format!;
        const targetMime = selectedCard.dataset.mime!;
        const isLossy = selectedCard.dataset.lossy === 'true';
        const quality = isLossy ? parseInt((this.container.querySelector('#fc-quality-slider') as HTMLInputElement).value) / 100 : 1;
        const createCopy = (this.container.querySelector('input[name="fc-output-type"]:checked') as HTMLInputElement).value === 'copy';

        // Show progress
        const progressSection = this.container.querySelector('.fc-progress');
        const convertBtn = this.container.querySelector('.fc-btn-convert') as HTMLButtonElement;
        if (progressSection) progressSection.classList.remove('hidden');
        if (convertBtn) convertBtn.disabled = true;

        try {
            let convertedBlob: Blob | null = null;

            if (this.currentOptions.sourceType === 'image') {
                convertedBlob = await this.convertImage(
                    this.currentOptions.sourceData as string,
                    targetMime,
                    quality
                );
            } else if (this.currentOptions.sourceType === 'audio') {
                convertedBlob = await this.convertAudio(
                    this.currentOptions.sourceData as ArrayBuffer,
                    targetMime,
                    targetFormat
                );
            } else if (this.currentOptions.sourceType === 'pdf') {
                // PDF conversion is more complex - for now just export current page as image
                convertedBlob = await this.convertPdfPage(
                    this.currentOptions.sourceData as ArrayBuffer,
                    targetMime
                );
            }

            if (convertedBlob) {
                // Generate output filename
                const baseName = this.currentOptions.fileName.replace(/\.[^.]+$/, '');
                const outputName = createCopy ? `${baseName}_converted.${targetFormat}` : `${baseName}.${targetFormat}`;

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
                throw new Error('Conversion failed');
            }

        } catch (error) {
            console.error('Conversion error:', error);
            this.resolvePromise?.({
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error'
            });

            // Show error in UI
            const progressText = this.container.querySelector('.fc-progress-text');
            if (progressText) {
                progressText.textContent = `Error: ${error instanceof Error ? error.message : 'Conversion failed'}`;
                progressText.classList.add('fc-error');
            }

            // Re-enable button after error
            if (convertBtn) convertBtn.disabled = false;
        }
    }

    /**
     * Convert image using Canvas API
     */
    private async convertImage(dataUrl: string, targetMime: string, quality: number): Promise<Blob> {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Could not get canvas context'));
                    return;
                }

                // Draw image (white background for formats without transparency)
                if (targetMime === 'image/jpeg') {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                ctx.drawImage(img, 0, 0);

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

    /**
     * Convert audio using Web Audio API
     * Note: Full format conversion requires FFmpeg - this is a basic implementation
     */
    private async convertAudio(data: ArrayBuffer, targetMime: string, targetFormat: string): Promise<Blob> {
        // For WAV output, we can use Web Audio API
        if (targetFormat === 'wav') {
            const audioContext = new AudioContext();
            const audioBuffer = await audioContext.decodeAudioData(data.slice(0));

            // Encode to WAV
            const wavBlob = this.encodeWAV(audioBuffer);
            await audioContext.close();
            return wavBlob;
        }

        // For other formats, we would need FFmpeg
        // For now, return the original with a warning
        throw new Error(`Converting to ${targetFormat.toUpperCase()} requires additional audio codecs. WAV conversion is supported.`);
    }

    /**
     * Encode AudioBuffer to WAV format
     */
    private encodeWAV(audioBuffer: AudioBuffer): Blob {
        const numChannels = audioBuffer.numberOfChannels;
        const sampleRate = audioBuffer.sampleRate;
        const format = 1; // PCM
        const bitDepth = 16;

        // Interleave channels
        const length = audioBuffer.length * numChannels * (bitDepth / 8);
        const buffer = new ArrayBuffer(44 + length);
        const view = new DataView(buffer);

        // WAV header
        const writeString = (offset: number, str: string) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        };

        writeString(0, 'RIFF');
        view.setUint32(4, 36 + length, true);
        writeString(8, 'WAVE');
        writeString(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, format, true);
        view.setUint16(22, numChannels, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * numChannels * (bitDepth / 8), true);
        view.setUint16(32, numChannels * (bitDepth / 8), true);
        view.setUint16(34, bitDepth, true);
        writeString(36, 'data');
        view.setUint32(40, length, true);

        // Write audio data
        const channels: Float32Array[] = [];
        for (let i = 0; i < numChannels; i++) {
            channels.push(audioBuffer.getChannelData(i));
        }

        let offset = 44;
        for (let i = 0; i < audioBuffer.length; i++) {
            for (let ch = 0; ch < numChannels; ch++) {
                const sample = Math.max(-1, Math.min(1, channels[ch][i]));
                view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
                offset += 2;
            }
        }

        return new Blob([buffer], { type: 'audio/wav' });
    }

    /**
     * Convert PDF page to image (basic implementation)
     */
    private async convertPdfPage(data: ArrayBuffer, targetMime: string): Promise<Blob> {
        // This would use pdf.js to render a page to canvas, then convert
        // For now, throw an error as this requires more complex setup
        throw new Error('PDF conversion requires additional setup. Please use the PDF viewer export feature.');
    }

    private close(): void {
        if (this.container) {
            this.container.classList.add('hidden');
        }

        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
            this.boundKeydownHandler = null;
        }

        // If closing without conversion, resolve with cancelled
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

