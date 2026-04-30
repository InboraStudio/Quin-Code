// Binary File Viewer Component - Multi-view binary analysis
import cytoscape, { Core } from 'cytoscape';
import dagre from 'cytoscape-dagre';
import { BinaryParser, BinaryInfo, ControlFlowGraph, BinaryParseError } from '../utils/binary-parser';

// Register layout algorithm
cytoscape.use(dagre);

export class BinaryViewer {
    private container: HTMLElement | null = null;
    private currentBinaryPath: string | null = null;
    private currentBinaryData: ArrayBuffer | null = null;
    private currentBinaryInfo: BinaryInfo | null = null;
    private currentView: 'hex' | 'info' | 'graph' = 'hex';
    private cy: Core | null = null;
    private hexScrollOffset: number = 0;
    private editorToHide: HTMLElement | null = null;
    private readonly HEX_CHUNK_SIZE = 4096; // Show 4KB at a time

    init(): void {
        // Container will be created dynamically
    }

    private createContainer(parentContainer: HTMLElement): void {
        this.container = document.createElement('div');
        this.container.id = `binary-viewer-${Date.now()}`;
        this.container.className = 'binary-viewer hidden';
        this.container.innerHTML = `
            <div class="binary-viewer-toolbar">
                <div class="binary-viewer-tabs">
                    <button class="binary-tab active" data-view="hex">
                        <span class="material-icons">data_object</span>
                        Hex View
                    </button>
                    <button class="binary-tab" data-view="info">
                        <span class="material-icons">info</span>
                        File Info
                    </button>
                    <button class="binary-tab" data-view="graph">
                        <span class="material-icons">account_tree</span>
                        Control Flow
                    </button>
                </div>
                <div class="binary-viewer-actions">
                    <button id="binary-search-btn" title="Search">
                        <span class="material-icons">search</span>
                    </button>
                    <button id="binary-refresh-btn" title="Refresh">
                        <span class="material-icons">refresh</span>
                    </button>
                </div>
            </div>
            <div class="binary-viewer-content">
                <div class="binary-view hex-view active">
                    <div class="hex-controls">
                        <input type="text" id="hex-offset-input" placeholder="Jump to offset (hex)" />
                        <button id="hex-jump-btn">Jump</button>
                    </div>
                    <div class="hex-dump" id="hex-dump"></div>
                </div>
                <div class="binary-view info-view">
                    <div class="info-content" id="info-content"></div>
                </div>
                <div class="binary-view graph-view">
                    <div class="graph-controls">
                        <button id="graph-fit-btn">Fit</button>
                        <button id="graph-center-btn">Center</button>
                        <button id="graph-zoom-in-btn">+</button>
                        <button id="graph-zoom-out-btn">−</button>
                    </div>
                    <div class="graph-canvas" id="graph-canvas"></div>
                </div>
            </div>
            <div class="binary-error hidden" id="binary-error">
                <div class="error-content">
                    <span class="material-icons">error</span>
                    <p id="binary-error-message"></p>
                </div>
            </div>
        `;

        parentContainer.appendChild(this.container);
        
        // Let it resize properly in flex container
        this.container.style.position = 'absolute';
        this.container.style.top = '0';
        this.container.style.left = '0';
        this.container.style.width = '100%';
        this.container.style.height = '100%';
        this.container.style.zIndex = '10';
        this.container.style.backgroundColor = 'var(--background)';
        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';

        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        // Tab switching
        const tabs = this.container?.querySelectorAll('.binary-tab');
        tabs?.forEach(tab => {
            tab.addEventListener('click', () => {
                const view = tab.getAttribute('data-view') as 'hex' | 'info' | 'graph';
                this.switchView(view);
            });
        });

        // Hex view controls
        document.getElementById('hex-jump-btn')?.addEventListener('click', () => {
            this.jumpToOffset();
        });

        document.getElementById('hex-offset-input')?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.jumpToOffset();
            }
        });

        // Graph controls
        document.getElementById('graph-fit-btn')?.addEventListener('click', () => {
            this.cy?.fit();
        });

        document.getElementById('graph-center-btn')?.addEventListener('click', () => {
            this.cy?.center();
        });

        document.getElementById('graph-zoom-in-btn')?.addEventListener('click', () => {
            this.cy?.zoom({
                level: this.cy.zoom() * 1.2,
                renderedPosition: { x: window.innerWidth / 2, y: window.innerHeight / 2 }
            });
        });

        document.getElementById('graph-zoom-out-btn')?.addEventListener('click', () => {
            this.cy?.zoom({
                level: this.cy.zoom() * 0.8,
                renderedPosition: { x: window.innerWidth / 2, y: window.innerHeight / 2 }
            });
        });

        // Hex view scrolling for virtual scrolling
        const hexDump = document.getElementById('hex-dump');
        hexDump?.addEventListener('scroll', (e) => {
            this.handleHexScroll(e);
        });

        // Refresh
        document.getElementById('binary-refresh-btn')?.addEventListener('click', () => {
            if (this.currentBinaryData && this.currentBinaryPath && this.container?.parentElement && this.editorToHide) {
                this.showBinary(this.currentBinaryData, '', this.currentBinaryPath, this.currentBinaryData.byteLength, this.container.parentElement, this.editorToHide);
            }
        });
    }

    /**
     * Show binary file in viewer
     */
    async showBinary(
        binaryData: ArrayBuffer, 
        fileName: string, 
        filePath: string, 
        fileSize: number,
        parentContainer: HTMLElement,
        editorContainer: HTMLElement
    ): Promise<void> {
        try {
            this.editorToHide = editorContainer;

            if (!this.container) {
                this.createContainer(parentContainer);
            } else if (this.container.parentElement !== parentContainer) {
                parentContainer.appendChild(this.container);
            }

            this.currentBinaryData = binaryData;
            this.currentBinaryPath = filePath;
            this.hexScrollOffset = 0;

            // Hide error
            this.hideError();

            // Check if it's a PE file
            if (!BinaryParser.isPE(binaryData)) {
                throw new BinaryParseError('Not a valid PE executable file');
            }

            // Parse binary
            this.currentBinaryInfo = await BinaryParser.parsePE(binaryData);

            // Show container
            this.show();

            // Render current view
            this.renderCurrentView();

        } catch (error) {
            this.showError(error instanceof Error ? error.message : 'Unknown error occurred');
        }
    }

    private renderCurrentView(): void {
        switch (this.currentView) {
            case 'hex':
                this.renderHexView();
                break;
            case 'info':
                this.renderInfoView();
                break;
            case 'graph':
                this.renderGraphView();
                break;
        }
    }

    private renderHexView(): void {
        if (!this.currentBinaryData) return;

        const hexDump = document.getElementById('hex-dump');
        if (!hexDump) return;

        const lines = BinaryParser.generateHexDump(this.currentBinaryData, this.hexScrollOffset, this.HEX_CHUNK_SIZE);

        hexDump.innerHTML = `<pre>${lines.join('\n')}</pre>`;
    }

    private renderInfoView(): void {
        if (!this.currentBinaryInfo) return;

        const infoContent = document.getElementById('info-content');
        if (!infoContent) return;

        const info = this.currentBinaryInfo;

        let html = '<div class="info-sections">';

        // General Info
        html += `
            <div class="info-section">
                <h3>General Information</h3>
                <table class="info-table">
                    <tr><td>File Size:</td><td>${this.formatFileSize(info.fileSize)}</td></tr>
                    <tr><td>Format:</td><td>${info.format}</td></tr>
                    <tr><td>Architecture:</td><td>${info.architecture}</td></tr>
                    <tr><td>Entry Point:</td><td>0x${info.entryPoint?.toString(16).toUpperCase()}</td></tr>
                </table>
            </div>
        `;

        // DOS Header
        if (info.dosHeader) {
            html += `
                <div class="info-section">
                    <h3>DOS Header</h3>
                    <table class="info-table">
                        <tr><td>Signature:</td><td>${info.dosHeader.signature}</td></tr>
                        <tr><td>PE Offset:</td><td>0x${info.dosHeader.addressOfNewExeHeader.toString(16).toUpperCase()}</td></tr>
                    </table>
                </div>
            `;
        }

        // NT Headers
        if (info.ntHeaders) {
            html += `
                <div class="info-section">
                    <h3>NT Headers</h3>
                    <table class="info-table">
                        <tr><td>Machine:</td><td>${info.ntHeaders.machine}</td></tr>
                        <tr><td>Sections:</td><td>${info.ntHeaders.numberOfSections}</td></tr>
                        <tr><td>Timestamp:</td><td>${info.ntHeaders.timeDateStampFormatted}</td></tr>
                        <tr><td>Image Base:</td><td>0x${info.ntHeaders.imageBase.toString(16).toUpperCase()}</td></tr>
                        <tr><td>Subsystem:</td><td>${info.ntHeaders.subsystem}</td></tr>
                        <tr><td>Characteristics:</td><td>${info.ntHeaders.characteristics.join(', ')}</td></tr>
                    </table>
                </div>
            `;
        }

        // Sections
        if (info.sections && info.sections.length > 0) {
            html += `
                <div class="info-section">
                    <h3>Sections</h3>
                    <table class="info-table sections-table">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Virtual Address</th>
                                <th>Virtual Size</th>
                                <th>Raw Size</th>
                                <th>Characteristics</th>
                            </tr>
                        </thead>
                        <tbody>
            `;

            info.sections.forEach(section => {
                html += `
                    <tr>
                        <td>${section.name}</td>
                        <td>0x${section.virtualAddress.toString(16).toUpperCase()}</td>
                        <td>${this.formatFileSize(section.virtualSize)}</td>
                        <td>${this.formatFileSize(section.sizeOfRawData)}</td>
                        <td>${section.characteristics.join(', ')}</td>
                    </tr>
                `;
            });

            html += `
                        </tbody>
                    </table>
                </div>
            `;
        }

        html += '</div>';
        infoContent.innerHTML = html;
    }

    private renderGraphView(): void {
        if (!this.currentBinaryData || !this.currentBinaryInfo) return;

        const graphCanvas = document.getElementById('graph-canvas');
        if (!graphCanvas) return;

        // Extract CFG
        const cfg = BinaryParser.extractControlFlow(this.currentBinaryData, this.currentBinaryInfo.entryPoint || 0);

        // Clear previous graph
        if (this.cy) {
            this.cy.destroy();
        }

        // Create cytoscape graph
        this.cy = cytoscape({
            container: graphCanvas,
            elements: [
                ...cfg.nodes.map(node => ({
                    data: {
                        id: node.id,
                        label: `${node.type}\n0x${node.address.toString(16).toUpperCase()}`
                    }
                })),
                ...cfg.edges.map(edge => ({
                    data: {
                        source: edge.source,
                        target: edge.target,
                        label: edge.type
                    }
                }))
            ],
            style: [
                {
                    selector: 'node',
                    style: {
                        'background-color': '#4a9eff',
                        'label': 'data(label)',
                        'text-valign': 'center',
                        'text-halign': 'center',
                        'color': '#fff',
                        'font-size': '12px',
                        'width': '80px',
                        'height': '40px',
                        'shape': 'rectangle',
                        'text-wrap': 'wrap',
                        'border-width': 2,
                        'border-color': '#2d7dd2'
                    }
                },
                {
                    selector: 'node[type="entry"]',
                    style: {
                        'background-color': '#4caf50',
                        'border-color': '#2e7d32'
                    }
                },
                {
                    selector: 'node[type="exit"]',
                    style: {
                        'background-color': '#f44336',
                        'border-color': '#c62828'
                    }
                },
                {
                    selector: 'edge',
                    style: {
                        'width': 2,
                        'line-color': '#888',
                        'target-arrow-color': '#888',
                        'target-arrow-shape': 'triangle',
                        'curve-style': 'bezier',
                        'label': 'data(label)',
                        'font-size': '10px',
                        'text-rotation': 'autorotate',
                        'color': '#666'
                    }
                },
                {
                    selector: 'edge[type="jump"]',
                    style: {
                        'line-color': '#ff9800',
                        'target-arrow-color': '#ff9800',
                        'line-style': 'dashed'
                    }
                },
                {
                    selector: 'edge[type="call"]',
                    style: {
                        'line-color': '#9c27b0',
                        'target-arrow-color': '#9c27b0'
                    }
                }
            ],
            layout: {
                name: 'dagre',
                rankDir: 'TB',
                nodeSep: 50,
                rankSep: 100,
                padding: 30
            } as any
        });

        // Enable pan and zoom
        this.cy.userPanningEnabled(true);
        this.cy.userZoomingEnabled(true);
        this.cy.boxSelectionEnabled(false);
    }

    private switchView(view: 'hex' | 'info' | 'graph'): void {
        this.currentView = view;

        // Update tab active state
        const tabs = this.container?.querySelectorAll('.binary-tab');
        tabs?.forEach(tab => {
            if (tab.getAttribute('data-view') === view) {
                tab.classList.add('active');
            } else {
                tab.classList.remove('active');
            }
        });

        // Update view active state
        const views = this.container?.querySelectorAll('.binary-view');
        views?.forEach(v => {
            if (v.classList.contains(`${view}-view`)) {
                v.classList.add('active');
            } else {
                v.classList.remove('active');
            }
        });

        // Render the selected view
        this.renderCurrentView();
    }

    private jumpToOffset(): void {
        const input = document.getElementById('hex-offset-input') as HTMLInputElement;
        if (!input) return;

        const offsetStr = input.value.trim();
        if (!offsetStr) return;

        try {
            const offset = parseInt(offsetStr, 16);
            if (isNaN(offset) || offset < 0) {
                throw new Error('Invalid offset');
            }

            this.hexScrollOffset = offset;
            this.renderHexView();
            input.value = '';
        } catch (error) {
            this.showError('Invalid hex offset');
            setTimeout(() => this.hideError(), 3000);
        }
    }

    private handleHexScroll(event: Event): void {
        // Implement virtual scrolling if needed
        // For now, simple implementation
    }

    private formatFileSize(bytes: number): string {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
    }

    private showError(message: string): void {
        const errorDiv = document.getElementById('binary-error');
        const errorMessage = document.getElementById('binary-error-message');

        if (errorDiv && errorMessage) {
            errorMessage.textContent = message;
            errorDiv.classList.remove('hidden');
        }
    }

    private hideError(): void {
        const errorDiv = document.getElementById('binary-error');
        if (errorDiv) {
            errorDiv.classList.add('hidden');
        }
    }

    show(): void {
        if (this.container) {
            this.container.classList.remove('hidden');
        }
        // Hide local editor
        if (this.editorToHide) {
            this.editorToHide.style.display = 'none';
        }
    }

    hide(): void {
        if (this.container) {
            this.container.classList.add('hidden');
        }
        // Show local editor
        if (this.editorToHide) {
            this.editorToHide.style.display = 'block';
            this.editorToHide = null;
        }

        // Cleanup graph
        if (this.cy) {
            this.cy.destroy();
            this.cy = null;
        }
    }

    /**
     * Static helper to check if file is a binary executable
     */
    static isBinaryFile(fileName: string): boolean {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        const binaryExtensions = ['exe', 'dll', 'sys', 'ocx', 'scr', 'cpl', 'drv'];
        return binaryExtensions.includes(ext);
    }
}
