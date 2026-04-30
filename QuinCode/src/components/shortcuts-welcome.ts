// Shortcuts Welcome Screen - First-run preset selector
// Beautiful intro screen for selecting keyboard shortcut preferences

import { ShortcutsManager, PresetName, shortcutsManager } from '../core/shortcuts-manager';

export class ShortcutsWelcome {
    private container: HTMLElement | null = null;
    private isVisible: boolean = false;
    private shortcutsManager: ShortcutsManager;
    private onComplete: ((preset: PresetName) => void) | null = null;

    constructor(manager?: ShortcutsManager) {
        this.shortcutsManager = manager || shortcutsManager;
    }

    /**
     * Initialize the welcome screen
     */
    init(): void {
        this.createWelcomeScreen();
        this.setupEventListeners();
    }

    /**
     * Create the welcome screen HTML
     */
    private createWelcomeScreen(): void {
        this.container = document.createElement('div');
        this.container.id = 'shortcuts-welcome';
        this.container.className = 'shortcuts-welcome hidden';

        this.container.innerHTML = `
            <div class="welcome-overlay"></div>
            <div class="welcome-container">
                <div class="welcome-header">
                    <div class="welcome-logo">
                        <img src="./utility Icons/icons8-lightning-bolt-100.png" alt="QuinCode" class="welcome-logo-img">
                    </div>
                    <h1 class="welcome-title">Welcome to QuinCode</h1>
                    <p class="welcome-subtitle">Choose your keyboard shortcuts style to get started</p>
                </div>
                
                <div class="welcome-presets">
                    <div class="preset-card" data-preset="default">
                        <div class="preset-icon">
                            <span class="material-icons">keyboard</span>
                        </div>
                        <h3 class="preset-name">QuinCode Default</h3>
                        <p class="preset-description">Optimized shortcuts designed specifically for QuinCode</p>
                        <div class="preset-preview">
                            <div class="preview-shortcut">
                                <span class="preview-label">Save</span>
                                <div class="preview-keys">
                                    <span class="key-badge modifier">Ctrl</span>
                                    <span class="key-badge key">S</span>
                                </div>
                            </div>
                            <div class="preview-shortcut">
                                <span class="preview-label">New File</span>
                                <div class="preview-keys">
                                    <span class="key-badge modifier">Ctrl</span>
                                    <span class="key-badge key">N</span>
                                </div>
                            </div>
                            <div class="preview-shortcut">
                                <span class="preview-label">Toggle Terminal</span>
                                <div class="preview-keys">
                                    <span class="key-badge modifier">Ctrl</span>
                                    <span class="key-badge key">\`</span>
                                </div>
                            </div>
                        </div>
                        <div class="preset-badge">Recommended</div>
                    </div>
                    
                    <div class="preset-card" data-preset="vscode">
                        <div class="preset-icon vscode">
                            <span class="material-icons">code</span>
                        </div>
                        <h3 class="preset-name">VS Code</h3>
                        <p class="preset-description">Familiar shortcuts if you're coming from Visual Studio Code</p>
                        <div class="preset-preview">
                            <div class="preview-shortcut">
                                <span class="preview-label">Command Palette</span>
                                <div class="preview-keys">
                                    <span class="key-badge modifier">Ctrl</span>
                                    <span class="key-badge modifier">Shift</span>
                                    <span class="key-badge key">P</span>
                                </div>
                            </div>
                            <div class="preview-shortcut">
                                <span class="preview-label">Quick Open</span>
                                <div class="preview-keys">
                                    <span class="key-badge modifier">Ctrl</span>
                                    <span class="key-badge key">P</span>
                                </div>
                            </div>
                            <div class="preview-shortcut">
                                <span class="preview-label">Redo</span>
                                <div class="preview-keys">
                                    <span class="key-badge modifier">Ctrl</span>
                                    <span class="key-badge modifier">Shift</span>
                                    <span class="key-badge key">Z</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <div class="preset-card" data-preset="custom">
                        <div class="preset-icon custom">
                            <span class="material-icons">tune</span>
                        </div>
                        <h3 class="preset-name">Custom</h3>
                        <p class="preset-description">Start fresh and customize every shortcut to your preference</p>
                        <div class="preset-preview">
                            <div class="preset-custom-hint">
                                <span class="material-icons">edit</span>
                                <span>You can customize all shortcuts anytime in Help → Keyboard Shortcuts</span>
                            </div>
                        </div>
                    </div>
                </div>
                
                <div class="welcome-footer">
                    <button class="welcome-skip-btn">
                        <span>Skip for now</span>
                        <span class="skip-hint">Use default shortcuts</span>
                    </button>
                </div>
                
                <div class="welcome-progress">
                    <div class="progress-dot active"></div>
                    <div class="progress-dot"></div>
                    <div class="progress-dot"></div>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
    }

    /**
     * Setup event listeners
     */
    private setupEventListeners(): void {
        if (!this.container) return;

        // Preset cards
        const cards = this.container.querySelectorAll('.preset-card');
        cards.forEach(card => {
            card.addEventListener('click', () => {
                const preset = (card as HTMLElement).dataset.preset as PresetName;
                this.selectPreset(preset);
            });

            // Hover effects
            card.addEventListener('mouseenter', () => {
                card.classList.add('hover');
            });
            card.addEventListener('mouseleave', () => {
                card.classList.remove('hover');
            });
        });

        // Skip button
        const skipBtn = this.container.querySelector('.welcome-skip-btn');
        skipBtn?.addEventListener('click', () => {
            this.selectPreset('default');
        });
    }

    /**
     * Select a preset and close the welcome screen
     */
    private selectPreset(preset: PresetName): void {
        // Add selection animation
        const card = this.container?.querySelector(`[data-preset="${preset}"]`);
        card?.classList.add('selected');

        // Animate out
        setTimeout(() => {
            this.hide();
            this.shortcutsManager.switchPreset(preset);
            if (this.onComplete) {
                this.onComplete(preset);
            }
        }, 400);
    }

    /**
     * Show the welcome screen
     */
    show(onComplete?: (preset: PresetName) => void): void {
        if (!this.container) return;
        this.isVisible = true;
        this.onComplete = onComplete || null;
        this.container.classList.remove('hidden');

        // Trigger entrance animation
        requestAnimationFrame(() => {
            this.container?.classList.add('visible');
        });
    }

    /**
     * Hide the welcome screen
     */
    hide(): void {
        if (!this.container) return;
        this.isVisible = false;
        this.container.classList.remove('visible');

        setTimeout(() => {
            this.container?.classList.add('hidden');
        }, 300);
    }

    /**
     * Check if the welcome screen is visible
     */
    getIsVisible(): boolean {
        return this.isVisible;
    }
}

// Add styles for the welcome screen
const welcomeStyles = `
/* ========== Welcome Screen ========== */
.shortcuts-welcome {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 10001;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.3s ease;
}

.shortcuts-welcome.hidden {
    display: none;
}

.shortcuts-welcome.visible {
    opacity: 1;
}

.welcome-overlay {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(10, 10, 15, 0.98);
    backdrop-filter: blur(8px);
}

.welcome-container {
    position: relative;
    width: 90%;
    max-width: 900px;
    padding: 48px;
    text-align: center;
    animation: welcomeSlideUp 0.5s cubic-bezier(0.4, 0, 0.2, 1) 0.1s both;
}

@keyframes welcomeSlideUp {
    from {
        opacity: 0;
        transform: translateY(30px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

/* Header */
.welcome-header {
    margin-bottom: 48px;
}

.welcome-logo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 80px;
    height: 80px;
    margin-bottom: 24px;
    border-radius: 20px;
    background: linear-gradient(135deg, rgba(124, 58, 237, 0.2) 0%, rgba(139, 92, 246, 0.1) 100%);
    box-shadow: 0 0 40px rgba(124, 58, 237, 0.3);
    animation: logoPulse 2s ease-in-out infinite;
}

@keyframes logoPulse {
    0%, 100% {
        box-shadow: 0 0 40px rgba(124, 58, 237, 0.3);
    }
    50% {
        box-shadow: 0 0 60px rgba(124, 58, 237, 0.5);
    }
}

.welcome-logo-img {
    width: 48px;
    height: 48px;
    filter: drop-shadow(0 0 10px rgba(124, 58, 237, 0.5));
}

.welcome-title {
    margin: 0 0 12px;
    font-size: 36px;
    font-weight: 700;
    color: #ffffff;
    letter-spacing: -0.02em;
}

.welcome-subtitle {
    margin: 0;
    font-size: 16px;
    color: rgba(255, 255, 255, 0.6);
}

/* Preset Cards */
.welcome-presets {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
    margin-bottom: 40px;
}

.preset-card {
    position: relative;
    padding: 28px 24px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.08);
    cursor: pointer;
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    animation: cardFadeIn 0.5s cubic-bezier(0.4, 0, 0.2, 1) both;
}

.preset-card:nth-child(1) { animation-delay: 0.2s; }
.preset-card:nth-child(2) { animation-delay: 0.3s; }
.preset-card:nth-child(3) { animation-delay: 0.4s; }

@keyframes cardFadeIn {
    from {
        opacity: 0;
        transform: translateY(20px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.preset-card:hover,
.preset-card.hover {
    background: rgba(255, 255, 255, 0.06);
    border-color: rgba(124, 58, 237, 0.4);
    transform: translateY(-4px);
    box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
}

.preset-card.selected {
    border-color: var(--accent-primary, #7c3aed);
    box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.3);
    animation: cardSelected 0.4s ease forwards;
}

@keyframes cardSelected {
    0% {
        transform: scale(1);
    }
    50% {
        transform: scale(1.03);
    }
    100% {
        transform: scale(1);
        opacity: 0.5;
    }
}

.preset-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 56px;
    height: 56px;
    margin-bottom: 16px;
    border-radius: 14px;
    background: linear-gradient(135deg, rgba(124, 58, 237, 0.2) 0%, rgba(124, 58, 237, 0.1) 100%);
}

.preset-icon .material-icons {
    font-size: 28px;
    color: var(--accent-primary, #7c3aed);
}

.preset-icon.vscode {
    background: linear-gradient(135deg, rgba(0, 122, 204, 0.2) 0%, rgba(0, 122, 204, 0.1) 100%);
}

.preset-icon.vscode .material-icons {
    color: #007acc;
}

.preset-icon.custom {
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(16, 185, 129, 0.1) 100%);
}

.preset-icon.custom .material-icons {
    color: #10b981;
}

.preset-name {
    margin: 0 0 8px;
    font-size: 18px;
    font-weight: 600;
    color: #ffffff;
}

.preset-description {
    margin: 0 0 20px;
    font-size: 13px;
    color: rgba(255, 255, 255, 0.5);
    line-height: 1.5;
}

/* Preset Preview */
.preset-preview {
    padding: 14px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.2);
}

.preview-shortcut {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}

.preview-shortcut:last-child {
    border-bottom: none;
    padding-bottom: 0;
}

.preview-shortcut:first-child {
    padding-top: 0;
}

.preview-label {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.6);
}

.preview-keys {
    display: flex;
    align-items: center;
    gap: 4px;
}

.preset-preview .key-badge {
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    font-size: 10px;
}

.preset-custom-hint {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0;
    font-size: 12px;
    color: rgba(255, 255, 255, 0.5);
    text-align: left;
}

.preset-custom-hint .material-icons {
    font-size: 18px;
    color: #10b981;
}

/* Preset Badge */
.preset-badge {
    position: absolute;
    top: -10px;
    right: 16px;
    padding: 4px 12px;
    border-radius: 20px;
    background: linear-gradient(135deg, #7c3aed 0%, #8b5cf6 100%);
    color: #ffffff;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    box-shadow: 0 4px 15px rgba(124, 58, 237, 0.4);
}

/* Footer */
.welcome-footer {
    margin-bottom: 32px;
}

.welcome-skip-btn {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    padding: 12px 24px;
    border: none;
    border-radius: 10px;
    background: transparent;
    cursor: pointer;
    transition: all 0.2s ease;
}

.welcome-skip-btn span {
    color: rgba(255, 255, 255, 0.5);
    font-size: 14px;
    transition: color 0.2s ease;
}

.welcome-skip-btn .skip-hint {
    font-size: 11px;
    color: rgba(255, 255, 255, 0.3);
}

.welcome-skip-btn:hover span {
    color: rgba(255, 255, 255, 0.8);
}

/* Progress Dots */
.welcome-progress {
    display: flex;
    justify-content: center;
    gap: 8px;
}

.progress-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.2);
    transition: all 0.3s ease;
}

.progress-dot.active {
    width: 24px;
    border-radius: 4px;
    background: var(--accent-primary, #7c3aed);
}

/* Responsive */
@media (max-width: 800px) {
    .welcome-presets {
        grid-template-columns: 1fr;
        max-width: 400px;
        margin-left: auto;
        margin-right: auto;
    }
    
    .welcome-container {
        padding: 32px 24px;
    }
    
    .welcome-title {
        font-size: 28px;
    }
}

/* Light theme */
body.light-theme .welcome-overlay {
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.98) 0%, rgba(243, 244, 246, 0.98) 100%);
}

body.light-theme .welcome-title {
    color: #1f2937;
}

body.light-theme .welcome-subtitle {
    color: rgba(0, 0, 0, 0.5);
}

body.light-theme .preset-card {
    background: rgba(0, 0, 0, 0.02);
    border-color: rgba(0, 0, 0, 0.08);
}

body.light-theme .preset-card:hover {
    background: rgba(0, 0, 0, 0.04);
}

body.light-theme .preset-name {
    color: #1f2937;
}

body.light-theme .preset-description {
    color: rgba(0, 0, 0, 0.5);
}

body.light-theme .preset-preview {
    background: rgba(0, 0, 0, 0.05);
}

body.light-theme .preview-label {
    color: rgba(0, 0, 0, 0.6);
}

body.light-theme .preset-custom-hint {
    color: rgba(0, 0, 0, 0.5);
}

body.light-theme .welcome-skip-btn span {
    color: rgba(0, 0, 0, 0.4);
}

body.light-theme .welcome-skip-btn:hover span {
    color: rgba(0, 0, 0, 0.7);
}

body.light-theme .progress-dot {
    background: rgba(0, 0, 0, 0.15);
}
`;

// Inject styles
const styleElement = document.createElement('style');
styleElement.textContent = welcomeStyles;
document.head.appendChild(styleElement);
