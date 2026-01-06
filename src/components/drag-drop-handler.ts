// Drag and Drop Handler - Production-Ready File & Folder Drop Support
// Handles dropping files and folders onto the IDE with elegant dialogs

import { FileExplorer } from './file-explorer';
import { TabManager } from './tabs';
import { StatusBar } from './status-bar';
import { getFileIcon } from '../utils/file-icons';

interface DroppedItem {
    path: string;
    name: string;
    isDirectory: boolean;
}

type WorkspaceAction = 'replace' | 'new-window' | 'add-folder';

export class DragDropHandler {
    private fileExplorer: FileExplorer;
    private tabManager: TabManager;
    private statusBar: StatusBar;

    // DOM Elements
    private overlay: HTMLElement | null = null;
    private dropZone: HTMLElement | null = null;
    private workspaceDialog: HTMLElement | null = null;
    private multiFileDialog: HTMLElement | null = null;

    // State
    private isDragging = false;
    private dragCounter = 0;
    private pendingFolder: DroppedItem | null = null;

    constructor(fileExplorer: FileExplorer, tabManager: TabManager, statusBar: StatusBar) {
        this.fileExplorer = fileExplorer;
        this.tabManager = tabManager;
        this.statusBar = statusBar;
    }

    /**
     * Initialize drag and drop functionality
     */
    init(): void {
        this.createDropOverlay();
        this.createWorkspaceDialog();
        this.createMultiFileDialog();
        this.setupGlobalListeners();
        console.log('✅ Drag & Drop Handler initialized');
    }

    /**
     * Create the drop zone overlay
     */
    private createDropOverlay(): void {
        this.overlay = document.createElement('div');
        this.overlay.className = 'dd-overlay';
        this.overlay.innerHTML = `
            <div class="dd-backdrop"></div>
            <div class="dd-zone">
                <span class="material-icons dd-icon">cloud_upload</span>
                <h3 class="dd-title">Drop Files or Folders</h3>
                <p class="dd-subtitle">
                    Drop files to open them in the editor, or drop a folder to open as workspace
                </p>
                <div class="dd-hint">
                    <span class="material-icons dd-hint-icon">info</span>
                    <span>Supports all file types and folder structures</span>
                </div>
            </div>
        `;

        document.body.appendChild(this.overlay);
        this.dropZone = this.overlay.querySelector('.dd-zone');
    }

    /**
     * Create the workspace action dialog
     */
    private createWorkspaceDialog(): void {
        this.workspaceDialog = document.createElement('div');
        this.workspaceDialog.className = 'ws-dialog hidden';
        this.workspaceDialog.innerHTML = `
            <div class="ws-overlay"></div>
            <div class="ws-panel">
                <div class="ws-header">
                    <div class="ws-header-icon">
                        <span class="material-icons">folder_open</span>
                    </div>
                    <div class="ws-header-content">
                        <h3 class="ws-header-title">Open Folder</h3>
                        <p class="ws-header-subtitle">Choose how to open this folder</p>
                    </div>
                    <button class="ws-close-btn" aria-label="Close">
                        <span class="material-icons">close</span>
                    </button>
                </div>
                <div class="ws-body">
                    <div class="ws-path-preview">
                        <span class="material-icons ws-path-icon">folder</span>
                        <div class="ws-path-info">
                            <div class="ws-path-name"></div>
                            <div class="ws-path-full"></div>
                        </div>
                    </div>
                    <div class="ws-options">
                        <div class="ws-option primary" data-action="replace">
                            <div class="ws-option-icon">
                                <span class="material-icons">swap_horiz</span>
                            </div>
                            <div class="ws-option-content">
                                <div class="ws-option-title">Replace Current Workspace</div>
                                <div class="ws-option-desc">Close current folder and open this one</div>
                            </div>
                            <span class="material-icons ws-option-arrow">chevron_right</span>
                        </div>
                        <div class="ws-option" data-action="new-window">
                            <div class="ws-option-icon">
                                <span class="material-icons">open_in_new</span>
                            </div>
                            <div class="ws-option-content">
                                <div class="ws-option-title">Open in New Window</div>
                                <div class="ws-option-desc">Keep this workspace and open folder in new window</div>
                            </div>
                            <span class="material-icons ws-option-arrow">chevron_right</span>
                        </div>
                        <div class="ws-option" data-action="add-folder">
                            <div class="ws-option-icon">
                                <span class="material-icons">create_new_folder</span>
                            </div>
                            <div class="ws-option-content">
                                <div class="ws-option-title">Add to Workspace</div>
                                <div class="ws-option-desc">Add folder to current workspace (multi-root)</div>
                            </div>
                            <span class="material-icons ws-option-arrow">chevron_right</span>
                        </div>
                    </div>
                </div>
                <div class="ws-footer">
                    <div class="ws-footer-hint">
                        <span>Press <span class="ws-key">Esc</span> to cancel</span>
                    </div>
                    <button class="ws-cancel-btn">Cancel</button>
                </div>
            </div>
        `;

        document.body.appendChild(this.workspaceDialog);

        // Event listeners
        const closeBtn = this.workspaceDialog.querySelector('.ws-close-btn');
        const cancelBtn = this.workspaceDialog.querySelector('.ws-cancel-btn');
        const overlay = this.workspaceDialog.querySelector('.ws-overlay');
        const options = this.workspaceDialog.querySelectorAll('.ws-option');

        closeBtn?.addEventListener('click', () => this.hideWorkspaceDialog());
        cancelBtn?.addEventListener('click', () => this.hideWorkspaceDialog());
        overlay?.addEventListener('click', () => this.hideWorkspaceDialog());

        options.forEach(option => {
            option.addEventListener('click', () => {
                const action = option.getAttribute('data-action') as WorkspaceAction;
                this.handleWorkspaceAction(action);
            });
        });

        // Keyboard support
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !this.workspaceDialog?.classList.contains('hidden')) {
                this.hideWorkspaceDialog();
            }
        });
    }

    /**
     * Create the multi-file drop dialog
     */
    private createMultiFileDialog(): void {
        this.multiFileDialog = document.createElement('div');
        this.multiFileDialog.className = 'mf-dialog hidden';
        this.multiFileDialog.innerHTML = `
            <div class="mf-overlay"></div>
            <div class="mf-panel">
                <div class="mf-header">
                    <div class="mf-header-left">
                        <span class="material-icons mf-header-icon">file_copy</span>
                        <span class="mf-title">Opening Files</span>
                    </div>
                    <span class="mf-count">0</span>
                </div>
                <div class="mf-body">
                    <div class="mf-file-list"></div>
                </div>
                <div class="mf-footer">
                    <button class="mf-btn mf-btn-cancel">Cancel</button>
                    <button class="mf-btn mf-btn-open">Open All</button>
                </div>
            </div>
        `;

        document.body.appendChild(this.multiFileDialog);

        const cancelBtn = this.multiFileDialog.querySelector('.mf-btn-cancel');
        const overlay = this.multiFileDialog.querySelector('.mf-overlay');

        cancelBtn?.addEventListener('click', () => this.hideMultiFileDialog());
        overlay?.addEventListener('click', () => this.hideMultiFileDialog());
    }

    /**
     * Set up global drag and drop listeners
     */
    private setupGlobalListeners(): void {
        // Prevent default drag behaviors
        document.addEventListener('dragenter', (e) => this.handleDragEnter(e), true);
        document.addEventListener('dragover', (e) => this.handleDragOver(e), true);
        document.addEventListener('dragleave', (e) => this.handleDragLeave(e), true);
        document.addEventListener('drop', (e) => this.handleDrop(e), true);

        // Window focus - hide overlay if user cancels
        window.addEventListener('blur', () => {
            if (this.isDragging) {
                this.hideDropOverlay();
            }
        });
    }

    /**
     * Handle drag enter
     */
    private handleDragEnter(e: DragEvent): void {
        // Check if this is an internal drag
        if (e.dataTransfer?.types.includes('application/x-quincode-node') ||
            e.dataTransfer?.types.includes('application/x-quincode-nodes')) {
            return;
        }

        // Only handle files being dragged from OS
        if (e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();
            this.dragCounter++;
            this.showDropOverlay();
        }
    }

    /**
     * Handle drag over
     */
    private handleDragOver(e: DragEvent): void {
        // Check if this is an internal drag
        if (e.dataTransfer?.types.includes('application/x-quincode-node') ||
            e.dataTransfer?.types.includes('application/x-quincode-nodes')) {
            return;
        }

        if (e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            this.dropZone?.classList.add('drag-over');
        }
    }

    /**
     * Handle drag leave
     */
    private handleDragLeave(e: DragEvent): void {
        // Check if this is an internal drag
        if (e.dataTransfer?.types.includes('application/x-quincode-node') ||
            e.dataTransfer?.types.includes('application/x-quincode-nodes')) {
            return;
        }

        if (e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();

            this.dragCounter--;

            if (this.dragCounter === 0) {
                this.hideDropOverlay();
            }
        }
    }

    /**
     * Handle drop
     */
    private async handleDrop(e: DragEvent): Promise<void> {
        // Check if this is an internal drag
        if (e.dataTransfer?.types.includes('application/x-quincode-node') ||
            e.dataTransfer?.types.includes('application/x-quincode-nodes')) {
            return;
        }

        if (e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            e.stopPropagation();

            this.dragCounter = 0;
            this.hideDropOverlay();

            const files = e.dataTransfer?.files;
            const items = e.dataTransfer?.items;

            if (!files || files.length === 0) return;

            // ... (rest of function continues)
            this.processDroppedFiles(files, items);
        }
    }

    private async processDroppedFiles(files: FileList, items: DataTransferItemList | undefined): Promise<void> {

        // Process dropped items
        const droppedItems: DroppedItem[] = [];

        // Use webkitEntries for folder detection if available
        if (items && items.length > 0) {
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const entry = item.webkitGetAsEntry?.();

                if (entry) {
                    // For Electron, we need to get the actual path
                    const file = files[i];
                    const path = (file as any).path || file.name;

                    droppedItems.push({
                        path: path,
                        name: entry.name,
                        isDirectory: entry.isDirectory
                    });
                }
            }
        }

        // Fallback: use file.path (Electron-specific)
        if (droppedItems.length === 0) {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const path = (file as any).path;

                if (path) {
                    // Check if it's a directory using Electron API
                    const isDir = await this.checkIsDirectory(path);
                    droppedItems.push({
                        path: path,
                        name: file.name,
                        isDirectory: isDir
                    });
                }
            }
        }

        if (droppedItems.length === 0) {
            this.statusBar.showMessage('⚠️ Could not read dropped files', 3000);
            return;
        }

        // Handle dropped items
        await this.processDroppedItems(droppedItems);
    }

    /**
     * Check if a path is a directory
     */
    private async checkIsDirectory(path: string): Promise<boolean> {
        try {
            const result = await window.electronAPI.checkIsDirectory?.(path);
            return result?.isDirectory || false;
        } catch (error) {
            console.warn('DragDropHandler: Failed to check if directory, using extension fallback:', error);
            // Fallback: check if path has no extension (likely a folder)
            const hasExtension = path.includes('.') && path.lastIndexOf('.') > path.lastIndexOf('/') && path.lastIndexOf('.') > path.lastIndexOf('\\');
            return !hasExtension;
        }
    }

    /**
     * Process dropped items
     */
    private async processDroppedItems(items: DroppedItem[]): Promise<void> {
        // Separate files and folders
        const files = items.filter(item => !item.isDirectory);
        const folders = items.filter(item => item.isDirectory);

        // If there's a folder, show workspace dialog
        if (folders.length > 0) {
            // Use the first folder
            this.pendingFolder = folders[0];
            this.showWorkspaceDialog(folders[0]);
            return;
        }

        // Open files
        if (files.length === 1) {
            await this.openSingleFile(files[0]);
        } else if (files.length > 1) {
            await this.openMultipleFiles(files);
        }
    }

    /**
     * Open a single file
     */
    private async openSingleFile(item: DroppedItem): Promise<void> {
        try {
            const result = await window.electronAPI.readFile(item.path);
            if (result.success && result.content !== undefined) {
                this.tabManager.openFile(item.path, result.content);
                this.statusBar.showMessage(`✓ Opened: ${item.name}`, 2000);

                // Hide welcome screen
                document.getElementById('welcome-screen')?.classList.add('hidden');
            } else {
                this.statusBar.showMessage(`⚠️ Failed to read: ${item.name}`, 3000);
            }
        } catch (error) {
            console.error('Failed to open dropped file:', error);
            this.statusBar.showMessage(`⚠️ Error opening file`, 3000);
        }
    }

    /**
     * Open multiple files with progress dialog
     */
    private async openMultipleFiles(files: DroppedItem[]): Promise<void> {
        if (!this.multiFileDialog) return;

        const fileList = this.multiFileDialog.querySelector('.mf-file-list');
        const countEl = this.multiFileDialog.querySelector('.mf-count');
        const openBtn = this.multiFileDialog.querySelector('.mf-btn-open') as HTMLButtonElement;

        if (!fileList || !countEl || !openBtn) return;

        // Update count
        countEl.textContent = String(files.length);

        // Build file list
        fileList.innerHTML = files.map((file, index) => {
            const iconHtml = getFileIcon(file.name);
            return `
                <div class="mf-file-item" data-index="${index}">
                    <div class="mf-file-icon">${iconHtml}</div>
                    <div class="mf-file-info">
                        <div class="mf-file-name">${file.name}</div>
                        <div class="mf-file-path">${file.path}</div>
                    </div>
                    <span class="material-icons mf-file-status">check_circle</span>
                </div>
            `;
        }).join('');

        // Show dialog
        this.showMultiFileDialog();

        // Handle open all
        const handleOpenAll = async () => {
            openBtn.removeEventListener('click', handleOpenAll);
            openBtn.disabled = true;
            openBtn.textContent = 'Opening...';

            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const itemEl = fileList.querySelector(`[data-index="${i}"]`);

                try {
                    const result = await window.electronAPI.readFile(file.path);
                    if (result.success && result.content !== undefined) {
                        this.tabManager.openFile(file.path, result.content);
                        itemEl?.classList.add('loaded');
                    }
                } catch (error) {
                    console.error(`Failed to open: ${file.name}`, error);
                }

                // Small delay for visual feedback
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            // Hide welcome screen
            document.getElementById('welcome-screen')?.classList.add('hidden');

            this.statusBar.showMessage(`✓ Opened ${files.length} files`, 2000);

            setTimeout(() => {
                this.hideMultiFileDialog();
                openBtn.disabled = false;
                openBtn.textContent = 'Open All';
            }, 500);
        };

        openBtn.addEventListener('click', handleOpenAll);
    }

    /**
     * Show drop overlay
     */
    private showDropOverlay(): void {
        if (this.isDragging) return;
        this.isDragging = true;
        this.overlay?.classList.add('active');
    }

    /**
     * Hide drop overlay
     */
    private hideDropOverlay(): void {
        this.isDragging = false;
        this.dragCounter = 0;
        this.overlay?.classList.remove('active');
        this.dropZone?.classList.remove('drag-over');
    }

    /**
     * Show workspace dialog
     */
    private showWorkspaceDialog(folder: DroppedItem): void {
        if (!this.workspaceDialog) return;

        const nameEl = this.workspaceDialog.querySelector('.ws-path-name');
        const pathEl = this.workspaceDialog.querySelector('.ws-path-full');

        if (nameEl) nameEl.textContent = folder.name;
        if (pathEl) pathEl.textContent = folder.path;

        this.workspaceDialog.classList.remove('hidden');
        requestAnimationFrame(() => {
            this.workspaceDialog?.classList.add('active');
        });
    }

    /**
     * Hide workspace dialog
     */
    private hideWorkspaceDialog(): void {
        if (!this.workspaceDialog) return;

        this.workspaceDialog.classList.remove('active');
        setTimeout(() => {
            this.workspaceDialog?.classList.add('hidden');
        }, 300);

        this.pendingFolder = null;
    }

    /**
     * Show multi-file dialog
     */
    private showMultiFileDialog(): void {
        if (!this.multiFileDialog) return;

        this.multiFileDialog.classList.remove('hidden');
        requestAnimationFrame(() => {
            this.multiFileDialog?.classList.add('active');
        });
    }

    /**
     * Hide multi-file dialog
     */
    private hideMultiFileDialog(): void {
        if (!this.multiFileDialog) return;

        this.multiFileDialog.classList.remove('active');
        setTimeout(() => {
            this.multiFileDialog?.classList.add('hidden');
        }, 300);
    }

    /**
     * Handle workspace action
     */
    private async handleWorkspaceAction(action: WorkspaceAction): Promise<void> {
        if (!this.pendingFolder) return;

        const folderPath = this.pendingFolder.path;
        const folderName = this.pendingFolder.name;

        this.hideWorkspaceDialog();

        switch (action) {
            case 'replace':
                await this.replaceWorkspace(folderPath, folderName);
                break;
            case 'new-window':
                await this.openInNewWindow(folderPath);
                break;
            case 'add-folder':
                await this.addToWorkspace(folderPath, folderName);
                break;
        }
    }

    /**
     * Replace current workspace with dropped folder
     */
    private async replaceWorkspace(folderPath: string, folderName: string): Promise<void> {
        try {
            const tree = await window.electronAPI.readFolder(folderPath);
            this.fileExplorer.loadTree(folderPath, tree);

            // Update global workspace path
            (window as any).currentWorkspacePath = folderPath;

            // Dispatch folder opened event
            window.dispatchEvent(new CustomEvent('folder-opened', {
                detail: { path: folderPath }
            }));

            // Hide welcome screen
            document.getElementById('welcome-screen')?.classList.add('hidden');

            this.statusBar.showMessage(`✓ Opened workspace: ${folderName}`, 2000);
        } catch (error) {
            console.error('Failed to open folder:', error);
            this.statusBar.showMessage('⚠️ Failed to open folder', 3000);
        }
    }

    /**
     * Open folder in new window
     */
    private async openInNewWindow(folderPath: string): Promise<void> {
        try {
            // Use Electron to open new window with this folder
            await window.electronAPI.openFolderInNewWindow?.(folderPath);
            this.statusBar.showMessage('✓ Opening in new window...', 2000);
        } catch (error) {
            console.error('Failed to open new window:', error);
            // Fallback: show message
            this.statusBar.showMessage('⚠️ New window feature requires reload', 3000);
        }
    }

    /**
     * Add folder to current workspace (multi-root)
     */
    private async addToWorkspace(folderPath: string, folderName: string): Promise<void> {
        try {
            // For now, this replaces the workspace
            // TODO: Implement multi-root workspace support
            // Implementation notes:
            // 1. Modify FileExplorer to support multiple root nodes
            // 2. Store workspace roots in an array instead of single path
            // 3. Update UI to show multiple workspace folders
            // 4. Merge file trees from multiple roots
            await this.replaceWorkspace(folderPath, folderName);
            this.statusBar.showMessage(`Added folder: ${folderName} (multi-root coming soon)`, 3000);
        } catch (error) {
            console.error('Failed to add folder:', error);
            this.statusBar.showMessage('⚠️ Failed to add folder', 3000);
        }
    }

    /**
     * Cleanup
     */
    destroy(): void {
        this.overlay?.remove();
        this.workspaceDialog?.remove();
        this.multiFileDialog?.remove();
    }
}
