// Terminal Manager - Manages multiple terminal instances
import { TerminalInstance } from './terminal';

export class TerminalManager {
    private terminals: Map<string, TerminalInstance> = new Map();
    private activeTerminalId: string | null = null;
    private container: HTMLElement | null = null;
    private panel: HTMLElement | null = null;
    private tabsContainer: HTMLElement | null = null;
    private terminalIdCounter: number = 1;
    private defaultCwd: string = '';

    // MEMORY LEAK FIX: Store listener references for cleanup
    private listeners: Array<{ element: any, event: string, handler: any }> = [];

    constructor() {
        this.panel = document.getElementById('terminal-panel');
        this.container = document.getElementById('terminal-content');
        this.tabsContainer = document.getElementById('terminal-tabs');
    }

    public init(): void {
        this.setupEventListeners();

        // Listen for folder changes to update default CWD
        window.addEventListener('folder-opened', ((event: CustomEvent) => {
            this.defaultCwd = event.detail.path;
        }) as EventListener);

        // Listen for toggle terminal from menu
        window.addEventListener('toggle-terminal', () => {
            this.togglePanel();
        });

        // Listen for theme changes to update terminal colors
        window.addEventListener('theme-changed', () => {
            this.updateAllThemes();
        });
    }

    public updateAllThemes(): void {
        this.terminals.forEach(terminal => {
            terminal.updateTheme();
        });
    }

    private setupEventListeners(): void {
        // Helper to register and track listeners
        const addListener = (element: any, event: string, handler: any) => {
            if (!element) return;
            element.addEventListener(event, handler);
            this.listeners.push({ element, event, handler });
        };

        // New terminal button
        const newBtn = document.getElementById('terminal-new');
        if (newBtn) {
            const handler = () => this.createTerminal();
            addListener(newBtn, 'click', handler);
        }

        // Clear terminal button
        const clearBtn = document.getElementById('terminal-clear');
        if (clearBtn) {
            const handler = () => this.clearActive();
            addListener(clearBtn, 'click', handler);
        }

        // Close panel button
        const closeBtn = document.getElementById('terminal-close');
        if (closeBtn) {
            const handler = () => this.togglePanel();
            addListener(closeBtn, 'click', handler);
        }

        // REMOVED: Keyboard shortcuts (Ctrl+`) - should be handled by shortcuts-manager
        // This prevents conflicts and duplicate listeners

        // Setup panel resizer
        const resizer = this.panel?.querySelector('.terminal-resizer') as HTMLElement;
        if (resizer) {
            let isResizing = false;
            let startY = 0;
            let startHeight = 0;

            const mousedownHandler = (e: MouseEvent) => {
                isResizing = true;
                startY = e.clientY;
                startHeight = this.panel?.offsetHeight || 250;
                document.body.style.cursor = 'row-resize';
                document.body.style.userSelect = 'none';
            };

            let animationFrameId: number | null = null;

            const mousemoveHandler = (e: MouseEvent) => {
                if (!isResizing || !this.panel) return;

                // Prevent excessive updates
                if (animationFrameId) return;

                animationFrameId = requestAnimationFrame(() => {
                    if (!this.panel) return;
                    const deltaY = startY - e.clientY;
                    const newHeight = Math.max(100, Math.min(window.innerHeight * 0.8, startHeight + deltaY));
                    this.panel.style.height = `${newHeight}px`;

                    try {
                        this.resizeAll();
                    } catch (err) {
                        console.error('Error resizing terminals:', err);
                    }

                    animationFrameId = null;
                });
            };

            const mouseupHandler = () => {
                if (isResizing) {
                    isResizing = false;
                    document.body.style.cursor = '';
                    document.body.style.userSelect = '';
                }
            };

            addListener(resizer, 'mousedown', mousedownHandler);
            addListener(document, 'mousemove', mousemoveHandler);
            addListener(document, 'mouseup', mouseupHandler);
        }
    }

    public createTerminal(cwd?: string): string {
        if (!this.container || !this.tabsContainer) return '';

        const id = `terminal-${this.terminalIdCounter++}`;
        // Use provided cwd, defaultCwd, or let backend decide (usually user home directory)
        const terminalCwd = cwd || this.defaultCwd || '';

        // Create terminal container
        const terminalDiv = document.createElement('div');
        terminalDiv.classList.add('terminal-instance');
        terminalDiv.id = `terminal-${id}`;
        this.container.appendChild(terminalDiv);

        // Create terminal instance
        const terminal = new TerminalInstance(id, terminalDiv, terminalCwd);
        this.terminals.set(id, terminal);

        // Create tab
        this.createTab(id);

        // Switch to new terminal
        this.switchTerminal(id);

        // Show panel if hidden
        if (this.panel?.classList.contains('hidden')) {
            this.togglePanel();
        }

        return id;
    }

    private createTab(id: string): void {
        if (!this.tabsContainer) return;

        const tab = document.createElement('div');
        tab.classList.add('terminal-tab');
        tab.dataset.terminalId = id;

        const name = document.createElement('span');
        name.textContent = `PowerShell ${this.terminals.size}`;
        name.classList.add('terminal-tab-name');

        const closeBtn = document.createElement('button');
        closeBtn.classList.add('terminal-tab-close');
        closeBtn.innerHTML = '<span class="material-icons">close</span>';
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeTerminal(id);
        });

        tab.appendChild(name);
        tab.appendChild(closeBtn);

        tab.addEventListener('click', () => {
            this.switchTerminal(id);
        });

        this.tabsContainer.appendChild(tab);
    }

    public switchTerminal(id: string): void {
        // Hide all terminals
        this.terminals.forEach((terminal, termId) => {
            terminal.element.style.display = 'none';
            const tab = this.tabsContainer?.querySelector(`[data-terminal-id="${termId}"]`);
            tab?.classList.remove('active');
        });

        // Show selected terminal
        const terminal = this.terminals.get(id);
        if (terminal) {
            terminal.element.style.display = 'block';
            terminal.fit();
            terminal.focus();
            this.activeTerminalId = id;

            const tab = this.tabsContainer?.querySelector(`[data-terminal-id="${id}"]`);
            tab?.classList.add('active');
        }
    }

    public closeTerminal(id: string): void {
        const terminal = this.terminals.get(id);
        if (!terminal) return;

        // Dispose terminal
        terminal.dispose();
        terminal.element.remove();
        this.terminals.delete(id);

        // Remove tab
        const tab = this.tabsContainer?.querySelector(`[data-terminal-id="${id}"]`);
        tab?.remove();

        // Switch to another terminal if this was active
        if (this.activeTerminalId === id) {
            const remainingTerminals = Array.from(this.terminals.keys());
            if (remainingTerminals.length > 0) {
                this.switchTerminal(remainingTerminals[remainingTerminals.length - 1]);
            } else {
                this.activeTerminalId = null;
                // Hide panel if no terminals left
                if (!this.panel?.classList.contains('hidden')) {
                    this.togglePanel();
                }
            }
        }
    }

    public togglePanel(): void {
        this.panel?.classList.toggle('hidden');

        if (!this.panel?.classList.contains('hidden')) {
            // Create terminal if none exist
            if (this.terminals.size === 0) {
                this.createTerminal();
            } else {
                // Focus active terminal
                const activeTerminal = this.activeTerminalId && this.terminals.get(this.activeTerminalId);
                if (activeTerminal) {
                    activeTerminal.focus();
                }
            }
        }

        // Trigger resize event for editor
        window.dispatchEvent(new Event('resize'));
    }

    public clearActive(): void {
        if (this.activeTerminalId) {
            const terminal = this.terminals.get(this.activeTerminalId);
            terminal?.clear();
        }
    }

    public resizeAll(): void {
        this.terminals.forEach(terminal => terminal.fit());
    }

    public setDefaultCwd(cwd: string): void {
        this.defaultCwd = cwd;
    }

    /**
     * MEMORY LEAK FIX: Dispose all resources and clean up listeners
     */
    public dispose(): void {
        // Remove all event listeners
        this.listeners.forEach(({ element, event, handler }) => {
            element?.removeEventListener(event, handler);
        });
        this.listeners = [];

        // Dispose all terminals
        this.terminals.forEach(terminal => {
            terminal.dispose();
        });
        this.terminals.clear();

        // Clear references
        this.activeTerminalId = null;
        this.container = null;
        this.panel = null;
        this.tabsContainer = null;
    }
}
