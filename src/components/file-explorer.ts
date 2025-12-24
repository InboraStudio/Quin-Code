// File Explorer - Tree view for files and folders

import { TabManager } from './tabs';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { getFileIcon, getFolderIcon } from '../utils/file-icons';
import { StatusBar } from './status-bar';

interface FileNode {
    name: string;
    path: string;
    isDirectory: boolean;
    children?: FileNode[];
    expanded?: boolean;
}

export class FileExplorer {
    private tabManager: TabManager;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;
    private statusBar: StatusBar;
    private treeContainer: HTMLElement | null = null;
    private rootPath: string | null = null;
    private tree: FileNode[] = [];

    constructor(tabManager: TabManager, imagePreview: ImagePreview, binaryViewer: BinaryViewer, modelViewer: ModelViewer, statusBar: StatusBar) {
        this.tabManager = tabManager;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;
        this.statusBar = statusBar;
    }

    init(): void {
        this.treeContainer = document.getElementById('file-tree');
    }

    loadTree(rootPath: string, tree: FileNode[]): void {
        this.rootPath = rootPath;
        this.tree = tree;
        this.render();

        // Update workspace line count
        this.updateWorkspaceLineCount();
    }

    private render(): void {
        if (!this.treeContainer) return;

        if (this.tree.length === 0) {
            this.treeContainer.innerHTML = `
        <div class="empty-state">
          <span class="material-icons empty-icon">folder_off</span>
          <p>No folder opened</p>
          <button id="btn-open-folder-empty" class="primary-btn">Open Folder</button>
        </div>
      `;
            document.getElementById('btn-open-folder-empty')?.addEventListener('click', () => {
                window.electronAPI.openFolder();
            });
            return;
        }

        // Show root folder name
        const rootName = this.rootPath?.split(/[/\\]/).pop() || 'Project';

        this.treeContainer.innerHTML = `
      <div class="tree-root">
        <div class="tree-root-header">
          <span class="folder-icon"><span class="material-icons">folder</span></span>
          <span class="folder-name">${rootName}</span>
        </div>
        <div class="tree-content" id="tree-content"></div>
      </div>
    `;

        const treeContent = document.getElementById('tree-content');
        if (treeContent) {
            this.renderNodes(this.tree, treeContent, 0);
        }
    }

    private renderNodes(nodes: FileNode[], container: HTMLElement, depth: number): void {
        nodes.forEach(node => {
            const nodeEl = document.createElement('div');
            nodeEl.className = `tree-node ${node.isDirectory ? 'directory' : 'file'}`;
            // Removed manual padding - using CSS structural indentation instead

            if (node.isDirectory) {
                const isExpanded = node.expanded ?? false;
                const folderIcon = this.getFolderIcon(node.name, isExpanded);
                const chevronIcon = isExpanded ? 'icons8-chevron-down-100.png' : 'icons8-chevron-left-100.png';

                nodeEl.innerHTML = `
          <span class="expand-icon"><img src="./utility Icons/${chevronIcon}" class="expand-icon-img" alt="expand"></span>
          <span class="node-icon">${folderIcon}</span>
          <span class="node-name">${node.name}</span>
        `;

                // PERFORMANCE FIX: Only re-render this node's subtree, not entire tree
                nodeEl.addEventListener('click', (e) => {
                    e.stopPropagation();
                    node.expanded = !node.expanded;

                    // Update only this folder's icon and chevron
                    const newIsExpanded = node.expanded;
                    const newFolderIcon = this.getFolderIcon(node.name, newIsExpanded);
                    const newChevronIcon = newIsExpanded ? 'icons8-chevron-down-100.png' : 'icons8-chevron-left-100.png';

                    const chevronEl = nodeEl.querySelector('.expand-icon img') as HTMLImageElement;
                    const iconEl = nodeEl.querySelector('.node-icon') as HTMLElement;

                    if (chevronEl) chevronEl.src = `./utility Icons/${newChevronIcon}`;
                    if (iconEl) iconEl.innerHTML = newFolderIcon;

                    // Update children container
                    const existingChildContainer = nodeEl.nextElementSibling;
                    if (newIsExpanded && node.children && node.children.length > 0) {
                        if (!existingChildContainer || !existingChildContainer.classList.contains('tree-children')) {
                            const childContainer = document.createElement('div');
                            childContainer.className = 'tree-children';
                            this.renderNodes(node.children, childContainer, depth + 1);
                            nodeEl.after(childContainer);
                        }
                    } else {
                        if (existingChildContainer && existingChildContainer.classList.contains('tree-children')) {
                            existingChildContainer.remove();
                        }
                    }
                });

                container.appendChild(nodeEl);

                // Render children if expanded
                if (isExpanded && node.children && node.children.length > 0) {
                    const childContainer = document.createElement('div');
                    childContainer.className = 'tree-children';
                    this.renderNodes(node.children, childContainer, depth + 1);
                    container.appendChild(childContainer);
                }
            } else {
                const icon = this.getFileIcon(node.name);
                nodeEl.innerHTML = `
          <span class="expand-icon" style="visibility: hidden;"><span class="material-icons">chevron_right</span></span>
          <span class="node-icon">${icon}</span>
          <span class="node-name">${node.name}</span>
        `;

                // Open file on click
                nodeEl.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await this.openFile(node.path, node.name);
                });

                // Double-click also opens
                nodeEl.addEventListener('dblclick', async (e) => {
                    e.stopPropagation();
                    await this.openFile(node.path, node.name);
                });

                container.appendChild(nodeEl);
            }
        });
    }

    private async openFile(filePath: string, fileName: string): Promise<void> {
        // Check if it's a 3D model file
        if (ModelViewer.isModelFile(fileName)) {
            // Read binary and open as model tab
            const result = await window.electronAPI.readBinary(filePath);
            if (result.success && result.data) {
                this.tabManager.openModelFile(filePath, result.data, result.size || 0);
            } else {
                // USER-FACING ERROR NOTIFICATION
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read 3D model:', result.error);
            }
        } else if (BinaryViewer.isBinaryFile(fileName)) {
            // Read binary and open as binary tab
            const result = await window.electronAPI.readBinary(filePath);
            if (result.success && result.data) {
                this.tabManager.openBinaryFile(filePath, result.data, result.size || 0);
            } else {
                // USER-FACING ERROR NOTIFICATION
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read binary:', result.error);
            }
        } else if (ImagePreview.isImageFile(fileName)) {
            // Read image and open as image tab
            const result = await window.electronAPI.readImage(filePath);
            if (result.success && result.dataUrl) {
                this.tabManager.openImageFile(filePath, result.dataUrl, result.size || 0);
            } else {
                // USER-FACING ERROR NOTIFICATION
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read image:', result.error);
            }
        } else if (ImagePreview.isPdfFile(fileName)) {
            // Read PDF and open as PDF tab
            const result = await window.electronAPI.readBinary(filePath);
            if (result.success && result.data) {
                this.tabManager.openPdfFile(filePath, result.data, result.size || 0);
            } else {
                // USER-FACING ERROR NOTIFICATION
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read PDF:', result.error);
            }
        } else {
            // Open with text editor
            const result = await window.electronAPI.readFile(filePath);
            if (result.success && result.content !== undefined) {
                this.tabManager.openFile(filePath, result.content);
            } else {
                // USER-FACING ERROR NOTIFICATION
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read file:', result.error);
            }
        }
    }

    // Use shared utility
    private getFileIcon(fileName: string): string {
        return getFileIcon(fileName);
    }

    // Use shared utility
    private getFolderIcon(folderName: string, isExpanded: boolean): string {
        return getFolderIcon(folderName, isExpanded);
    }

    async refreshTree(): Promise<void> {
        if (this.rootPath) {
            const tree = await window.electronAPI.readFolder(this.rootPath);
            this.tree = tree;
            this.render();
        }
    }

    getRootPath(): string | null {
        return this.rootPath;
    }

    private async updateWorkspaceLineCount(): Promise<void> {
        if (!this.rootPath) {
            this.setWorkspaceLineCount(0, 'idle');
            return;
        }

        // Show loading state immediately
        this.setWorkspaceLineCount(0, 'loading', 'Counting workspace lines...');

        try {
            // Run asynchronously - won't block UI
            const lineCount = await window.electronAPI.getWorkspaceLineCount(this.rootPath);

            // Update with final count
            this.setWorkspaceLineCount(lineCount, 'complete');
        } catch (error) {
            console.error('Failed to get workspace line count:', error);
            this.setWorkspaceLineCount(0, 'error', 'Count failed');
        }
    }

    private setWorkspaceLineCount(count: number, status: 'idle' | 'loading' | 'complete' | 'error', message?: string): void {
        const containerEl = document.getElementById('status-workspace-lines');
        const textEl = document.getElementById('workspace-lines-text');
        const loadingEl = document.getElementById('workspace-lines-loading');

        if (!containerEl || !textEl || !loadingEl) return;

        // Update based on status
        if (status === 'loading') {
            textEl.textContent = 'Counting...';
            loadingEl.classList.remove('hidden');
            containerEl.setAttribute('data-status', 'loading');
            containerEl.setAttribute('data-progress', message || 'Counting workspace lines...');
            containerEl.setAttribute('title', message || 'Counting workspace lines...');
        } else {
            textEl.textContent = count > 0 ? `${count.toLocaleString()} lines` : 'No workspace';
            loadingEl.classList.add('hidden');
            containerEl.setAttribute('data-status', status);
            containerEl.removeAttribute('data-progress');
            containerEl.setAttribute('title', 'Total Lines of Code');
        }
    }
}
