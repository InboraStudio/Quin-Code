// Simplified Audio Viewer - Inline display like ImagePreview
import { FormatConverter } from './format-converter';

export class AudioViewer {
    private container: HTMLElement | null = null;
    private audioElement: HTMLAudioElement | null = null;
    private currentAudioPath: string | null = null;
    private currentAudioData: ArrayBuffer | null = null;
    private editorToHide: HTMLElement | null = null;
    private isDraggingSlider: boolean = false;
    private formatConverter: FormatConverter = new FormatConverter();

    // File size limit (50MB)
    private readonly MAX_FILE_SIZE = 50 * 1024 * 1024;

    constructor() {
        // Don't create container in constructor - created on demand
    }

    init(): void {
        // Container will be created when showAudio is called
    }

    static isAudioFile(fileName: string): boolean {
        const audioExtensions = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.opus', '.wma', '.webm'];
        return audioExtensions.some(ext => fileName.toLowerCase().endsWith(ext));
    }

    async showAudio(
        audioData: ArrayBuffer,
        fileName: string,
        filePath: string,
        fileSize: number,
        parentContainer: HTMLElement,
        editorContainer: HTMLElement
    ): Promise<void> {
        try {
            // Check file size
            if (fileSize > this.MAX_FILE_SIZE) {
                alert(`Audio file is too large (${this.formatFileSize(fileSize)}).\nMaximum supported size is ${this.formatFileSize(this.MAX_FILE_SIZE)}.`);
                return;
            }

            // Store editor reference
            this.editorToHide = editorContainer;

            // Hide editor, show audio viewer inline
            editorContainer.classList.add('hidden');

            // Create or get container
            if (!this.container) {
                this.container = document.createElement('div');
                this.container.className = 'audio-viewer-inline';
                parentContainer.appendChild(this.container);
            }

            // Reparent if needed
            if (this.container.parentElement !== parentContainer) {
                parentContainer.appendChild(this.container);
            }

            // Convert ArrayBuffer to base64 data URL (CSP-safe)
            this.currentAudioData = audioData;
            this.currentAudioPath = filePath;
            const base64 = this.arrayBufferToBase64(audioData);
            const mimeType = this.getMimeType(fileName);
            const dataUrl = `data:${mimeType};base64,${base64}`;

            // Build UI with Custom Controls
            this.container.innerHTML = `
                <div class="audio-viewer-wrapper">
                    <!-- Header Bar -->
                    <div class="audio-header">
                        <div class="audio-title">
                            <span class="audio-icon material-icons">music_note</span>
                            <span class="audio-filename">${this.escapeHtml(fileName)}</span>
                        </div>
                        <div class="audio-info-text">
                            <span>${this.formatFileSize(fileSize)}</span>
                            <span class="audio-separator">•</span>
                            <span>${fileName.split('.').pop()?.toUpperCase()}</span>
                        </div>
                        <button class="audio-btn icon-btn" id="audio-convert-btn" title="Convert Format">
                            <span class="material-icons">transform</span>
                        </button>
                    </div>

                    <!-- Main Player Area -->
                    <div class="audio-player-container">
                        
                        <!-- Visualization / Icon Placeholder -->
                        <div class="audio-visualizer-placeholder">
                            <div class="audio-placeholder-content">
                                <span class="material-icons audio-big-icon">audiotrack</span>
                                <div class="audio-status-text">Ready to Play</div>
                            </div>
                        </div>

                        <!-- Hidden Native Audio Element -->
                        <audio id="audio-element-inline" style="display: none;">
                            <source src="${dataUrl}" type="${mimeType}">
                            Your browser does not support the audio element.
                        </audio>

                        <!-- Custom Controls -->
                        <div class="custom-audio-controls">
                            <!-- Progress Bar -->
                            <div class="audio-progress-container">
                                <span id="audio-current-time" class="audio-time">0:00</span>
                                <div class="audio-slider-wrapper">
                                    <input type="range" id="audio-time-slider" class="audio-slider time-slider" min="0" max="100" value="0">
                                    <div class="audio-slider-progress" id="audio-time-progress"></div>
                                </div>
                                <span id="audio-total-time" class="audio-time">0:00</span>
                            </div>

                            <!-- Buttons Row -->
                            <div class="audio-buttons-row">
                                <!-- Volume Controls -->
                                <div class="audio-volume-container">
                                    <button class="audio-btn icon-btn" id="audio-mute-btn" title="Mute/Unmute">
                                        <span class="material-icons">volume_up</span>
                                    </button>
                                    <div class="audio-vol-slider-wrapper">
                                        <input type="range" id="audio-volume-slider" class="audio-slider vol-slider" min="0" max="100" value="100">
                                        <div class="audio-slider-progress" id="audio-vol-progress" style="width: 100%;"></div>
                                    </div>
                                </div>

                                <!-- Playback Controls -->
                                <div class="audio-playback-controls">
                                    <button class="audio-btn icon-btn secondary-btn" id="audio-rw-btn" title="Rewind 5s">
                                        <span class="material-icons">replay_5</span>
                                    </button>
                                    
                                    <button class="audio-btn play-btn-main" id="audio-play-btn" title="Play">
                                        <span class="material-icons">play_arrow</span>
                                    </button>

                                    <button class="audio-btn icon-btn secondary-btn" id="audio-ff-btn" title="Forward 5s">
                                        <span class="material-icons">forward_5</span>
                                    </button>
                                </div>

                                <!-- Extra Tools (Empty for balance or future use) -->
                                <div class="audio-extra-tools">
                                    <button class="audio-btn icon-btn" id="audio-loop-btn" title="Toggle Loop">
                                        <span class="material-icons" style="opacity: 0.5;">repeat</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Info Panel (Right Side) -->
                    <div class="audio-details">
                        <div class="audio-detail-section">
                            <div class="audio-detail-header">File Information</div>
                            <div class="audio-detail-row">
                                <span class="audio-detail-label">Name</span>
                                <span class="audio-detail-value">${this.escapeHtml(fileName)}</span>
                            </div>
                            <div class="audio-detail-row">
                                <span class="audio-detail-label">Path</span>
                                <span class="audio-detail-value path-value">${this.escapeHtml(filePath)}</span>
                            </div>
                            <div class="audio-detail-row">
                                <span class="audio-detail-label">Size</span>
                                <span class="audio-detail-value">${this.formatFileSize(fileSize)}</span>
                            </div>
                            <div class="audio-detail-row">
                                <span class="audio-detail-label">Type</span>
                                <span class="audio-detail-value">${mimeType}</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            // Show container
            this.container.style.display = 'flex';

            // Get audio element and setup
            this.audioElement = this.container.querySelector('#audio-element-inline');
            if (this.audioElement) {
                this.setupAudioEvents();
            }

        } catch (error) {
            console.error('Error loading audio file:', error);
            alert(`Failed to load audio file: ${error}\n\nThe audio format may not be supported.`);
            this.hide();
        }
    }

    setupAudioEvents(): void {
        if (!this.audioElement || !this.container) return;

        const playBtn = this.container.querySelector('#audio-play-btn');
        const playIcon = playBtn?.querySelector('.material-icons');
        const timeSlider = this.container.querySelector('#audio-time-slider') as HTMLInputElement;
        const timeProgress = this.container.querySelector('#audio-time-progress') as HTMLElement;
        const volumeSlider = this.container.querySelector('#audio-volume-slider') as HTMLInputElement;
        const volProgress = this.container.querySelector('#audio-vol-progress') as HTMLElement;
        const muteBtn = this.container.querySelector('#audio-mute-btn');
        const muteIcon = muteBtn?.querySelector('.material-icons');
        const currentTimeEl = this.container.querySelector('#audio-current-time');
        const totalTimeEl = this.container.querySelector('#audio-total-time');
        const loopBtn = this.container.querySelector('#audio-loop-btn');
        const rwBtn = this.container.querySelector('#audio-rw-btn');
        const ffBtn = this.container.querySelector('#audio-ff-btn');
        const statusText = this.container.querySelector('.audio-status-text');
        const convertBtn = this.container.querySelector('#audio-convert-btn');

        // Helper to update slider progress bar visual
        const updateSliderVisual = (slider: HTMLInputElement, progressEl: HTMLElement) => {
            const val = parseFloat(slider.value);
            const max = parseFloat(slider.max) || 100;
            const percent = (val / max) * 100;
            progressEl.style.width = `${percent}%`;
        };

        // --- Play/Pause ---
        const togglePlay = () => {
            if (!this.audioElement) return;
            if (this.audioElement.paused) {
                this.audioElement.play();
            } else {
                this.audioElement.pause();
            }
        };

        playBtn?.addEventListener('click', togglePlay);

        this.audioElement.addEventListener('play', () => {
            if (playIcon) playIcon.textContent = 'pause';
            if (playBtn) playBtn.classList.add('playing');
            if (statusText) statusText.textContent = 'Playing';
        });

        this.audioElement.addEventListener('pause', () => {
            if (playIcon) playIcon.textContent = 'play_arrow';
            if (playBtn) playBtn.classList.remove('playing');
            if (statusText) statusText.textContent = 'Paused';
        });

        this.audioElement.addEventListener('ended', () => {
            if (playIcon) playIcon.textContent = 'play_arrow';
            if (playBtn) playBtn.classList.remove('playing');
            if (statusText) statusText.textContent = 'Finished';
        });

        // --- Time Slider ---
        timeSlider?.addEventListener('input', (e) => {
            if (!this.audioElement) return;
            this.isDraggingSlider = true;
            const percent = parseFloat((e.target as HTMLInputElement).value);
            const time = (percent / 100) * this.audioElement.duration;
            if (currentTimeEl) currentTimeEl.textContent = this.formatTime(time);
            updateSliderVisual(timeSlider, timeProgress);
        });

        timeSlider?.addEventListener('change', (e) => {
            if (!this.audioElement) return;
            const percent = parseFloat((e.target as HTMLInputElement).value);
            const time = (percent / 100) * this.audioElement.duration;
            this.audioElement.currentTime = time;
            this.isDraggingSlider = false;
        });

        this.audioElement.addEventListener('timeupdate', () => {
            if (!this.audioElement || this.isDraggingSlider) return;

            const percent = (this.audioElement.currentTime / this.audioElement.duration) * 100;
            if (!isNaN(percent)) {
                timeSlider.value = percent.toString();
                updateSliderVisual(timeSlider, timeProgress);
            }
            if (currentTimeEl) currentTimeEl.textContent = this.formatTime(this.audioElement.currentTime);
        });

        this.audioElement.addEventListener('loadedmetadata', () => {
            if (!this.audioElement) return;
            if (totalTimeEl) totalTimeEl.textContent = this.formatTime(this.audioElement.duration);
            if (statusText) statusText.textContent = 'Ready';
        });

        // --- Volume ---
        const updateVolumeIcon = (vol: number) => {
            if (!muteIcon) return;
            if (vol === 0) muteIcon.textContent = 'volume_off';
            else if (vol < 0.5) muteIcon.textContent = 'volume_down';
            else muteIcon.textContent = 'volume_up';
        };

        volumeSlider?.addEventListener('input', (e) => {
            if (!this.audioElement) return;
            const vol = parseFloat((e.target as HTMLInputElement).value) / 100;
            this.audioElement.volume = vol;
            this.audioElement.muted = false;
            updateSliderVisual(volumeSlider, volProgress);
            updateVolumeIcon(vol);
        });

        muteBtn?.addEventListener('click', () => {
            if (!this.audioElement) return;
            this.audioElement.muted = !this.audioElement.muted;
            if (this.audioElement.muted) {
                if (muteIcon) muteIcon.textContent = 'volume_off';
                volumeSlider.value = '0';
                updateSliderVisual(volumeSlider, volProgress);
            } else {
                const vol = this.audioElement.volume * 100;
                volumeSlider.value = vol.toString();
                updateSliderVisual(volumeSlider, volProgress);
                updateVolumeIcon(this.audioElement.volume);
            }
        });

        // --- Extra Controls ---
        rwBtn?.addEventListener('click', () => {
            if (this.audioElement) this.audioElement.currentTime = Math.max(0, this.audioElement.currentTime - 5);
        });

        ffBtn?.addEventListener('click', () => {
            if (this.audioElement) this.audioElement.currentTime = Math.min(this.audioElement.duration, this.audioElement.currentTime + 5);
        });

        loopBtn?.addEventListener('click', () => {
            if (!this.audioElement) return;
            this.audioElement.loop = !this.audioElement.loop;
            const icon = loopBtn.querySelector('.material-icons') as HTMLElement;
            if (icon) icon.style.opacity = this.audioElement.loop ? '1' : '0.5';
            if (this.audioElement.loop) loopBtn.classList.add('active');
            else loopBtn.classList.remove('active');
        });

        // Convert format
        convertBtn?.addEventListener('click', () => this.openFormatConverter());
    }

    hide(): void {
        if (this.container) {
            this.container.style.display = 'none';
        }

        // Show the editor container
        if (this.editorToHide) {
            this.editorToHide.classList.remove('hidden');
            this.editorToHide = null;
        }

        // Stop playback
        if (this.audioElement) {
            this.audioElement.pause();
            this.audioElement.src = '';
        }
    }

    arrayBufferToBase64(buffer: ArrayBuffer): string {
        let binary = '';
        const bytes = new Uint8Array(buffer);
        const len = bytes.byteLength;
        for (let i = 0; i < len; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    getMimeType(fileName: string): string {
        const ext = fileName.toLowerCase().split('.').pop();
        const mimeTypes: { [key: string]: string } = {
            'mp3': 'audio/mpeg',
            'wav': 'audio/wav',
            'ogg': 'audio/ogg',
            'm4a': 'audio/mp4',
            'aac': 'audio/aac',
            'flac': 'audio/flac',
            'opus': 'audio/opus',
            'wma': 'audio/x-ms-wma',
            'webm': 'audio/webm'
        };
        return mimeTypes[ext || ''] || 'audio/mpeg';
    }

    escapeHtml(text: string): string {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    formatTime(seconds: number): string {
        if (isNaN(seconds) || !isFinite(seconds)) return '0:00';

        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    formatFileSize(bytes: number): string {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
    }

    private async openFormatConverter(): Promise<void> {
        if (!this.currentAudioPath || !this.currentAudioData) {
            console.error('No audio loaded to convert');
            return;
        }

        const fileName = this.currentAudioPath.split(/[/\\]/).pop() || 'audio';

        const result = await this.formatConverter.showModal({
            sourceType: 'audio',
            sourcePath: this.currentAudioPath,
            sourceData: this.currentAudioData,
            fileName: fileName
        });

        if (result.success && result.outputPath) {
            console.log('Audio converted successfully:', result.outputPath);
        }
    }

    // Dispose and cleanup resources
    dispose(): void {
        // Stop and cleanup audio
        if (this.audioElement) {
            this.audioElement.pause();
            this.audioElement.src = '';
            this.audioElement = null;
        }

        // Remove container from DOM
        if (this.container) {
            this.container.remove();
            this.container = null;
        }

        // Clear references
        this.currentAudioPath = null;
        this.currentAudioData = null;
        this.editorToHide = null;
    }
}
