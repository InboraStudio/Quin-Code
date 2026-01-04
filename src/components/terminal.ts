// Terminal Component - Manages a single xterm.js terminal instance
import { Terminal } from 'xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import 'xterm/css/xterm.css';

export class TerminalInstance {
    private term: Terminal;
    private fitAddon: FitAddon;
    private container: HTMLElement;
    public id: string;
    public cwd: string;
    private resizeHandler: (() => void) | null = null;
    private isDisposed: boolean = false;

    constructor(id: string, container: HTMLElement, cwd: string = '') {
        this.id = id;
        this.container = container;
        this.cwd = cwd;

        // Create terminal with configuration
        this.term = new Terminal({
            cursorBlink: true,
            fontSize: 14,
            fontFamily: 'Consolas, "Courier New", monospace',
            theme: this.getThemeFromCSS(),
            scrollback: 1000,
            convertEol: true
        });

        // Add addons
        this.fitAddon = new FitAddon();
        this.term.loadAddon(this.fitAddon);
        this.term.loadAddon(new WebLinksAddon());

        // Open terminal in container
        this.term.open(container);
        this.fitAddon.fit();

        // Setup IPC communication
        this.setupTerminalCommunication();

        // Handle terminal input
        this.term.onData((data) => {
            if (!this.isDisposed) {
                window.electronAPI.terminal.write(this.id, data);
            }
        });

        // Auto-fit on resize with proper cleanup
        this.resizeHandler = () => this.fit();
        window.addEventListener('resize', this.resizeHandler);
    }

    private setupTerminalCommunication(): void {
        // Listen for data from the backend
        window.electronAPI.terminal.onData((event: any, payload: { id: string; data: string }) => {
            if (payload.id === this.id && !this.isDisposed) {
                this.term.write(payload.data);
            }
        });

        // Listen for terminal exit
        window.electronAPI.terminal.onExit((event: any, payload: { id: string }) => {
            if (payload.id === this.id && !this.isDisposed) {
                this.term.write('\r\n\x1b[1;31mTerminal process exited\x1b[0m\r\n');
            }
        });

        // Create the terminal process with error handling
        try {
            // Detect appropriate shell based on platform
            window.electronAPI.terminal.create({
                id: this.id,
                cwd: this.cwd
                // Let backend decide the shell (defaults to PowerShell on Windows)
            }).catch((error: any) => {
                console.error('Failed to create terminal process:', error);
                if (!this.isDisposed) {
                    this.term.write('\r\n\x1b[1;31mFailed to start terminal process\x1b[0m\r\n');
                }
            });
        } catch (error) {
            console.error('Error creating terminal:', error);
        }
    }

    public write(data: string): void {
        if (!this.isDisposed) {
            this.term.write(data);
        }
    }

    public clear(): void {
        if (!this.isDisposed) {
            this.term.clear();
        }
    }

    public fit(): void {
        if (this.isDisposed) return;

        try {
            this.fitAddon.fit();

            // Validate dimensions before notifying backend
            const cols = this.term.cols;
            const rows = this.term.rows;

            if (cols > 0 && rows > 0 && cols < 1000 && rows < 1000) {
                // Notify backend of size change
                window.electronAPI.terminal.resize(
                    this.id,
                    cols,
                    rows
                ).catch((error: any) => {
                    console.error('Failed to resize terminal:', error);
                });
            } else {
                console.warn('Invalid terminal dimensions:', { cols, rows });
            }
        } catch (error) {
            console.error('Error fitting terminal:', error);
        }
    }

    public focus(): void {
        if (!this.isDisposed) {
            this.term.focus();
        }
    }

    public dispose(): void {
        if (this.isDisposed) return;

        this.isDisposed = true;

        // Remove resize listener to prevent memory leak
        if (this.resizeHandler) {
            window.removeEventListener('resize', this.resizeHandler);
            this.resizeHandler = null;
        }

        // Kill the backend process
        try {
            window.electronAPI.terminal.kill(this.id);
        } catch (error) {
            console.error('Error killing terminal:', error);
        }

        // Dispose the terminal UI
        try {
            this.term.dispose();
        } catch (error) {
            console.error('Error disposing terminal:', error);
        }
    }

    public updateTheme(): void {
        const theme = this.getThemeFromCSS();
        this.term.options.theme = theme;
    }

    private getThemeFromCSS(): any {
        const styles = getComputedStyle(document.body);

        // Helper to get color or fallback
        const getCol = (varName: string, fallback: string) => {
            const val = styles.getPropertyValue(varName).trim();
            return val || fallback;
        };

        return {
            background: getCol('--editor-background', '#1e1e1e'),
            foreground: getCol('--text-color', '#cccccc'),
            cursor: getCol('--text-color', '#ffffff'),
            selectionBackground: getCol('--selection-background', 'rgba(255, 255, 255, 0.3)'),
            black: '#000000',
            red: '#cd3131',
            green: '#0dbc79',
            yellow: '#e5e510',
            blue: '#2472c8',
            magenta: '#bc3fbc',
            cyan: '#11a8cd',
            white: '#e5e5e5',
            brightBlack: '#666666',
            brightRed: '#f14c4c',
            brightGreen: '#23d18b',
            brightYellow: '#f5f543',
            brightBlue: '#3b8eea',
            brightMagenta: '#d670d6',
            brightCyan: '#29b8db',
            brightWhite: '#ffffff'
        };
    }

    public get element(): HTMLElement {
        return this.container;
    }
}
