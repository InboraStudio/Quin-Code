// @ts-ignore
import ImageEditor from '../vendor/tui-image-editor/tui-image-editor.js';

export interface EditorOptions {
    imagePath: string;
    imageData: string; // base64 
    width: number;
    height: number;
}

export interface EditorResult {
    success: boolean;
    imageData?: string; // modified base64
    error?: string;
}

export class TuiImageEditor {
    private container: HTMLElement | null = null;
    private editor: ImageEditor | null = null;
    private resolvePromise: ((value: EditorResult) => void) | null = null;
    private boundKeydownHandler: ((e: KeyboardEvent) => void) | null = null;
    private boundResizeHandler: (() => void) | null = null;
    private menuObserver: MutationObserver | null = null;
    private submenuObserver: MutationObserver | null = null;

    constructor() {
        this.init();
        this.boundResizeHandler = this.handleResize.bind(this);
    }

    init(): void {
        this.createContainer();
    }

    private createContainer(): void {
        if (this.container) return;

        this.container = document.createElement('div');
        this.container.id = 'tui-image-editor-container';
        this.container.className = 'tui-image-editor-modal hidden';
        this.container.innerHTML = `
            <div class="tui-modal-overlay"></div>
            <div class="tui-modal-panel">
                <div class="tui-modal-header">
                    <h2>Image Editor</h2>
                    <div class="tui-modal-actions">
                        <button class="tui-btn tui-btn-cancel">Cancel</button>
                        <button class="tui-btn tui-btn-apply">Apply & Save</button>
                    </div>
                </div>
                <div class="tui-editor-wrapper" id="tui-editor"></div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const overlay = this.container.querySelector('.tui-modal-overlay');
        const cancelBtn = this.container.querySelector('.tui-btn-cancel');
        const applyBtn = this.container.querySelector('.tui-btn-apply');

        overlay?.addEventListener('click', () => this.close());
        cancelBtn?.addEventListener('click', () => this.close());
        applyBtn?.addEventListener('click', () => this.applyChanges());
    }

    showModal(options: EditorOptions): Promise<EditorResult> {
        return new Promise((resolve) => {
            this.resolvePromise = resolve;

            if (!this.container) {
                this.createContainer();
            }

            // Remove hidden class and show modal
            this.container!.classList.remove('hidden');

            // Small delay to ensure DOM is ready
            setTimeout(() => {
                this.initEditor(options);
            }, 50);

            // Setup keyboard listener
            this.boundKeydownHandler = (e: KeyboardEvent) => {
                if (e.key === 'Escape') this.close();
            };
            document.addEventListener('keydown', this.boundKeydownHandler);
        });
    }

    private initEditor(options: EditorOptions): void {
        const editorElement = document.getElementById('tui-editor');
        if (!editorElement) {
            console.error('Editor element not found');
            this.resolvePromise?.({
                success: false,
                error: 'Editor element not found'
            });
            return;
        }

        try {
            // Clear any existing editor
            if (this.editor) {
                this.editor.destroy();
                this.editor = null;
            }

            // Theme configuration matching our CSS
            const darkTheme = {
                'common.bi.image': '',
                'common.bisize.width': '0',
                'common.bisize.height': '0',
                'common.backgroundImage': 'none',
                'common.backgroundColor': '#1e1e1e',
                'common.border': '0px',

                // Header
                'header.backgroundImage': 'none',
                'header.backgroundColor': 'transparent',
                'header.border': '0px',

                // Load button
                'loadButton.backgroundColor': '#fff',
                'loadButton.border': '1px solid #ddd',
                'loadButton.color': '#222',
                'loadButton.fontFamily': "'Noto Sans', sans-serif",
                'loadButton.fontSize': '12px',

                // Download button
                'downloadButton.backgroundColor': '#fdba3b',
                'downloadButton.border': '1px solid #fdba3b',
                'downloadButton.color': '#fff',
                'downloadButton.fontFamily': "'Noto Sans', sans-serif",
                'downloadButton.fontSize': '12px',

                // Main menu
                'menu.normalIcon.color': '#8a8a8a',
                'menu.activeIcon.color': '#007acc',
                'menu.disabledIcon.color': '#444',
                'menu.hoverIcon.color': '#e9e9e9',
                'menu.iconSize.width': '24px',
                'menu.iconSize.height': '24px',

                // Submenu
                'submenu.normalIcon.color': '#8a8a8a',
                'submenu.activeIcon.color': '#007acc',
                'submenu.iconSize.width': '32px',
                'submenu.iconSize.height': '32px',

                'submenu.backgroundColor': '#252526',
                'submenu.partition.color': '#3e3e42',

                'submenu.normalLabel.color': '#8a8a8a',
                'submenu.normalLabel.fontWeight': 'normal',
                'submenu.activeLabel.color': '#fff',
                'submenu.activeLabel.fontWeight': 'normal',

                // Checkbox style
                'checkbox.border': '1px solid #555',
                'checkbox.backgroundColor': '#fff',

                // Range style
                'range.pointer.color': '#007acc',
                'range.bar.color': '#666',
                'range.subbar.color': '#007acc',
                'range.disabledPointer.color': '#414141',
                'range.disabledBar.color': '#282828',
                'range.disabledSubbar.color': '#414141',

                'range.value.color': '#fff',
                'range.value.fontWeight': 'normal',
                'range.value.fontSize': '11px',
                'range.value.border': '0',
                'range.value.backgroundColor': '#007acc',
                'range.title.color': '#fff',
                'range.title.fontWeight': 'normal',

                // Colorpicker style
                'colorpicker.button.border': '1px solid #555',
                'colorpicker.title.color': '#fff'
            };

            this.editor = new ImageEditor(editorElement, {
                cssMaxWidth: editorElement.clientWidth,
                cssMaxHeight: editorElement.clientHeight,
                usageStatistics: false,
                includeUI: {
                    loadImage: {
                        path: options.imageData || options.imagePath,
                        name: 'Image'
                    },
                    theme: darkTheme,
                    menu: ['crop', 'flip', 'rotate', 'draw', 'shape', 'icon', 'text', 'filter'],
                    uiSize: {
                        width: '100%',
                        height: '100%'
                    },
                    menuBarPosition: 'bottom'
                },
                selectionStyle: {
                    cornerSize: 20,
                    rotatingPointOffset: 70
                }
            });

            // Add active class for animation
            this.container!.classList.add('active');

            // Setup mutation observers to fix inline styles
            this.setupObservers();

            // Fix layout after editor is fully loaded
            setTimeout(() => {
                this.fixLayout();
                if (this.boundResizeHandler) {
                    window.addEventListener('resize', this.boundResizeHandler);
                }
            }, 300);

        } catch (error) {
            console.error('Failed to initialize image editor:', error);
            this.resolvePromise?.({
                success: false,
                error: error instanceof Error ? error.message : 'Failed to initialize editor'
            });
            this.close();
        }
    }

    private setupObservers(): void {
        // Observe main menu
        const mainMenu = document.querySelector('.tui-image-editor-menu');
        if (mainMenu) {
            this.menuObserver = new MutationObserver(() => {
                this.fixMenuLayout(mainMenu as HTMLElement);
            });
            this.menuObserver.observe(mainMenu, {
                attributes: true,
                attributeFilter: ['style'],
                childList: true,
                subtree: true
            });
            this.fixMenuLayout(mainMenu as HTMLElement);
        }

        // Observe submenu
        const submenu = document.querySelector('.tui-image-editor-submenu');
        if (submenu) {
            this.submenuObserver = new MutationObserver(() => {
                this.fixSubmenuLayout(submenu as HTMLElement);
            });
            this.submenuObserver.observe(submenu, {
                attributes: true,
                attributeFilter: ['style'],
                childList: true,
                subtree: true
            });
            this.fixSubmenuLayout(submenu as HTMLElement);
        }

        // Setup submenu visibility controller
        this.setupSubmenuVisibilityController();
    }

    private setupSubmenuVisibilityController(): void {
        // Hide submenu initially
        const submenu = document.querySelector('.tui-image-editor-submenu') as HTMLElement;
        if (submenu) {
            submenu.style.display = 'none';
        }

        // Observe menu for active state changes
        const mainMenu = document.querySelector('.tui-image-editor-menu');
        if (!mainMenu) return;

        const controlSubmenuVisibility = () => {
            const submenu = document.querySelector('.tui-image-editor-submenu') as HTMLElement;
            if (!submenu) return;

            // Check if any menu item is active
            const activeMenuItem = mainMenu.querySelector('.tui-image-editor-item.active');

            if (activeMenuItem) {
                // Show submenu when a tool is active
                submenu.style.display = 'flex';
            } else {
                // Hide submenu when no tool is active
                submenu.style.display = 'none';
            }
        };

        // Create observer for menu item clicks
        const menuObserver = new MutationObserver(() => {
            controlSubmenuVisibility();
        });

        menuObserver.observe(mainMenu, {
            attributes: true,
            attributeFilter: ['class'],
            childList: true,
            subtree: true
        });

        // Also listen for click events on menu items
        mainMenu.addEventListener('click', () => {
            setTimeout(controlSubmenuVisibility, 50);
        });

        // Initial check
        setTimeout(controlSubmenuVisibility, 100);
    }

    private fixMenuLayout(menu: HTMLElement): void {
        if (!menu) return;

        // Prevent TUI from overriding our styles
        menu.style.width = '';
        menu.style.height = '';
        menu.style.position = 'absolute';
        menu.style.bottom = '24px';
        menu.style.left = '50%';
        menu.style.transform = 'translateX(-50%)';
        menu.style.zIndex = '100';

        // Fix menu items
        const items = menu.querySelectorAll('.tui-image-editor-item');
        items.forEach((item: Element) => {
            const el = item as HTMLElement;
            el.style.width = '';
            el.style.height = '';
            el.style.margin = '0';
            el.style.display = 'flex';
            el.style.alignItems = 'center';
            el.style.justifyContent = 'center';
        });
    }

    private fixSubmenuLayout(submenu: HTMLElement): void {
        if (!submenu) return;

        // Prevent TUI from overriding our styles
        submenu.style.width = '';
        submenu.style.height = '';
        submenu.style.position = 'absolute';
        submenu.style.bottom = '100px';
        submenu.style.left = '50%';
        submenu.style.transform = 'translateX(-50%)';
        submenu.style.zIndex = '99';
        submenu.style.display = 'flex';
        submenu.style.alignItems = 'center';
        submenu.style.justifyContent = 'center';

        // Fix submenu content
        const content = submenu.querySelector('div');
        if (content) {
            content.style.width = '100%';
            content.style.height = '100%';
            content.style.display = 'flex';
            content.style.alignItems = 'center';
            content.style.justifyContent = 'center';
            content.style.margin = '0';
            content.style.padding = '0';
        }
    }

    private fixLayout(): void {
        // Fix canvas positioning
        const canvas = document.querySelector('.tui-image-editor-canvas-container');
        if (canvas) {
            (canvas as HTMLElement).style.position = 'relative';
            (canvas as HTMLElement).style.width = '100%';
            (canvas as HTMLElement).style.height = '100%';
        }

        // Re-apply our CSS classes
        const mainMenu = document.querySelector('.tui-image-editor-menu');
        if (mainMenu) {
            this.fixMenuLayout(mainMenu as HTMLElement);
        }

        const submenu = document.querySelector('.tui-image-editor-submenu');
        if (submenu) {
            this.fixSubmenuLayout(submenu as HTMLElement);
        }

        // Trigger editor resize
        if (this.editor && (this.editor as any).ui?.resizeEditor) {
            (this.editor as any).ui.resizeEditor();
        }
    }

    private handleResize(): void {
        if (this.editor && (this.editor as any).ui?.resizeEditor) {
            (this.editor as any).ui.resizeEditor();
            // Re-fix layout after resize
            setTimeout(() => this.fixLayout(), 100);
        }
    }

    private applyChanges(): void {
        if (!this.editor) {
            this.resolvePromise?.({
                success: false,
                error: 'Editor not initialized'
            });
            return;
        }

        try {
            const imageData = this.editor.toDataURL();
            this.resolvePromise?.({
                success: true,
                imageData
            });
            this.close();
        } catch (error) {
            console.error('Failed to apply changes:', error);
            this.resolvePromise?.({
                success: false,
                error: error instanceof Error ? error.message : 'Failed to save image'
            });
        }
    }

    private cleanup(): void {
        // Remove observers
        if (this.menuObserver) {
            this.menuObserver.disconnect();
            this.menuObserver = null;
        }
        if (this.submenuObserver) {
            this.submenuObserver.disconnect();
            this.submenuObserver = null;
        }

        // Remove event listeners
        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
            this.boundKeydownHandler = null;
        }
        if (this.boundResizeHandler) {
            window.removeEventListener('resize', this.boundResizeHandler);
        }

        // Destroy editor
        if (this.editor) {
            try {
                this.editor.destroy();
            } catch (error) {
                console.error('Error destroying editor:', error);
            }
            this.editor = null;
        }
    }

    private close(): void {
        if (this.container) {
            this.container.classList.remove('active');
            setTimeout(() => {
                this.container?.classList.add('hidden');
                this.cleanup();

                // Reset promise
                if (this.resolvePromise) {
                    this.resolvePromise({
                        success: false,
                        error: 'Editor closed by user'
                    });
                    this.resolvePromise = null;
                }
            }, 300);
        }
    }

    dispose(): void {
        this.cleanup();
        if (this.container) {
            this.container.remove();
            this.container = null;
        }
    }
}