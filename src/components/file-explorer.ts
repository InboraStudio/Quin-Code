// File Explorer - Tree view for files and folders

import { TabManager } from './tabs';
import { ImagePreview } from './image-preview';
import { MarkdownPreview } from './markdown-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { UnsupportedFileWarning } from './unsupported-file-warning';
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
    private unsupportedFileWarning: UnsupportedFileWarning;
    private treeContainer: HTMLElement | null = null;
    private rootPath: string | null = null;
    private tree: FileNode[] = [];
    private contextMenu: HTMLElement | null = null;
    private clipboard: { type: 'copy' | 'cut'; path: string } | null = null;
    private draggedItemPath: string | null = null;
    private zoomLevel: number = 1.0;

    constructor(
        tabManager: TabManager,
        imagePreview: ImagePreview,
        binaryViewer: BinaryViewer,
        modelViewer: ModelViewer,
        statusBar: StatusBar,
        unsupportedFileWarning: UnsupportedFileWarning
    ) {
        this.tabManager = tabManager;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;
        this.statusBar = statusBar;
        this.unsupportedFileWarning = unsupportedFileWarning;
    }

    init(): void {
        this.treeContainer = document.getElementById('file-tree');

        // Restore zoom level
        const savedZoom = localStorage.getItem('file-explorer-zoom');
        if (savedZoom) {
            this.zoomLevel = parseFloat(savedZoom);
            this.applyZoom();
        }

        // Add zoom listener
        this.treeContainer?.addEventListener('wheel', (e) => {
            if (e.ctrlKey) {
                e.preventDefault();
                e.stopPropagation();
                if (e.deltaY > 0) {
                    this.zoomOut();
                } else {
                    this.zoomIn();
                }
            }
        }, { passive: false });

        this.initContextMenu();

        // Close context menu when clicking outside
        document.addEventListener('click', (e) => {
            if (this.contextMenu && !this.contextMenu.contains(e.target as Node)) {
                this.hideContextMenu();
            }
        });

        // Initialize buttons
        const openFolderBtn = document.getElementById('btn-open-folder');
        if (openFolderBtn) {
            openFolderBtn.addEventListener('click', () => {
                window.electronAPI.openFolder();
            });
        }

        const searchFilesBtn = document.getElementById('btn-search-files');
        if (searchFilesBtn) {
            searchFilesBtn.addEventListener('click', () => {
                if ((window as any).globalSearch) {
                    (window as any).globalSearch.open('file');
                }
            });
        }
    }

    private initContextMenu(): void {
        // Create context menu element
        this.contextMenu = document.createElement('div');
        this.contextMenu.className = 'file-explorer-context-menu hidden';
        this.contextMenu.innerHTML = `
            <div class="context-menu-item" data-action="new-file">
                <span class="material-icons">insert_drive_file</span>
                <span>New File</span>
            </div>
            <div class="context-menu-item" data-action="new-folder">
                <span class="material-icons">create_new_folder</span>
                <span>New Folder</span>
            </div>
            <div class="context-menu-separator"></div>
            <div class="context-menu-item" data-action="rename">
                <span class="material-icons">edit</span>
                <span>Rename</span>
            </div>
            <div class="context-menu-item" data-action="delete">
                <span class="material-icons">delete</span>
                <span>Delete</span>
            </div>
            <div class="context-menu-separator"></div>
            <div class="context-menu-item" data-action="copy">
                <span class="material-icons">content_copy</span>
                <span>Copy</span>
            </div>
            <div class="context-menu-item" data-action="cut">
                <span class="material-icons">content_cut</span>
                <span>Cut</span>
            </div>
            <div class="context-menu-item" data-action="paste">
                <span class="material-icons">content_paste</span>
                <span>Paste</span>
            </div>
            <div class="context-menu-separator"></div>
            <div class="context-menu-item" data-action="copy-path">
                <span class="material-icons">link</span>
                <span>Copy Path</span>
            </div>
            <div class="context-menu-item" data-action="reveal">
                <span class="material-icons">folder_open</span>
                <span>Reveal in Explorer</span>
            </div>
        `;
        document.body.appendChild(this.contextMenu);

        // Add click handlers to context menu items
        this.contextMenu.addEventListener('click', (e) => {
            const target = (e.target as HTMLElement).closest('.context-menu-item') as HTMLElement;
            if (target) {
                const action = target.dataset.action;
                const contextPath = this.contextMenu?.dataset.path || '';
                const isDirectory = this.contextMenu?.dataset.isDirectory === 'true';

                this.handleContextMenuAction(action!, contextPath, isDirectory);
                this.hideContextMenu();
            }
        });
    }

    loadTree(rootPath: string, tree: FileNode[]): void {
        // Unwatch previous workspace if any
        if (this.rootPath) {
            window.electronAPI.unwatchFolder(this.rootPath);
        }

        this.rootPath = rootPath;
        this.tree = tree;
        this.render();

        // Update workspace line count
        this.updateWorkspaceLineCount();

        // Start watching the new workspace for changes
        this.startWatching();
    }

    private startWatching(): void {
        if (!this.rootPath) return;

        // Start watching this workspace
        window.electronAPI.watchFolder(this.rootPath).then(success => {
            if (success) {
                console.log('📁 File watcher started for workspace');
            } else {
                console.warn('⚠️ Failed to start file watcher');
            }
        });

        // Listen for file system changes
        window.electronAPI.onFolderChanged((_event, data) => {
            // Only refresh if the change is in our current workspace
            if (data.workspacePath === this.rootPath) {
                console.log('🔄 Auto-refreshing file explorer...');
                this.refreshTreeWithState();
            }
        });
    }

    private async refreshTreeWithState(): Promise<void> {
        if (!this.rootPath) return;

        // Store current expanded state
        const expandedPaths = this.getExpandedPaths();

        // Refresh the tree
        const tree = await window.electronAPI.readFolder(this.rootPath);
        this.tree = tree;
        this.render();

        // Restore expanded state
        this.restoreExpandedPaths(expandedPaths);

        // Update workspace line count when files change
        this.updateWorkspaceLineCount();
    }

    private getExpandedPaths(): Set<string> {
        const expandedPaths = new Set<string>();

        const collectExpanded = (nodes: FileNode[]) => {
            nodes.forEach(node => {
                if (node.isDirectory && node.expanded) {
                    expandedPaths.add(node.path);
                    if (node.children) {
                        collectExpanded(node.children);
                    }
                }
            });
        };

        collectExpanded(this.tree);
        return expandedPaths;
    }

    private restoreExpandedPaths(expandedPaths: Set<string>): void {
        const restore = (nodes: FileNode[]) => {
            nodes.forEach(node => {
                if (node.isDirectory && expandedPaths.has(node.path)) {
                    node.expanded = true;
                    if (node.children) {
                        restore(node.children);
                    }
                }
            });
        };

        restore(this.tree);
    }

    private showContextMenu(x: number, y: number, path: string, isDirectory: boolean): void {
        if (!this.contextMenu) return;

        // Store context info
        this.contextMenu.dataset.path = path;
        this.contextMenu.dataset.isDirectory = String(isDirectory);

        // Position the menu
        this.contextMenu.style.left = `${x}px`;
        this.contextMenu.style.top = `${y}px`;
        this.contextMenu.classList.remove('hidden');

        // Update paste item state
        const pasteItem = this.contextMenu.querySelector('[data-action="paste"]') as HTMLElement;
        if (pasteItem) {
            if (this.clipboard && isDirectory) {
                pasteItem.classList.remove('disabled');
            } else {
                pasteItem.classList.add('disabled');
            }
        }
    }

    private hideContextMenu(): void {
        if (this.contextMenu) {
            this.contextMenu.classList.add('hidden');
        }
    }

    private async handleContextMenuAction(action: string, contextPath: string, isDirectory: boolean): Promise<void> {
        try {
            switch (action) {
                case 'new-file':
                    await this.createNewFile(isDirectory ? contextPath : this.getParentPath(contextPath));
                    break;

                case 'new-folder':
                    await this.createNewFolder(isDirectory ? contextPath : this.getParentPath(contextPath));
                    break;

                case 'rename':
                    await this.renameItem(contextPath);
                    break;

                case 'delete':
                    await this.deleteItem(contextPath);
                    break;

                case 'copy':
                    this.clipboard = { type: 'copy', path: contextPath };
                    this.statusBar.showMessage(`Copied: ${contextPath.split(/[/\\\\]/).pop()}`, 2000);
                    break;

                case 'cut':
                    this.clipboard = { type: 'cut', path: contextPath };
                    this.statusBar.showMessage(`Cut: ${contextPath.split(/[/\\\\]/).pop()}`, 2000);
                    break;

                case 'paste':
                    if (this.clipboard && isDirectory) {
                        await this.pasteItem(contextPath);
                    }
                    break;

                case 'copy-path':
                    await navigator.clipboard.writeText(contextPath);
                    this.statusBar.showMessage('Path copied to clipboard', 2000);
                    break;

                case 'reveal':
                    const result = await window.electronAPI.showItemInFolder(contextPath);
                    if (!result.success) {
                        this.statusBar.showMessage(`Failed to reveal: ${result.error}`, 3000);
                    }
                    break;
            }
        } catch (error) {
            console.error('Context menu action failed:', error);
            this.statusBar.showMessage(`Action failed: ${error}`, 3000);
        }
    }

    private async createNewFile(dirPath: string): Promise<void> {
        // Create a temporary placeholder file entry in the tree and show inline input
        const tempName = 'untitled.txt';

        // First create the file, then allow rename
        const result = await window.electronAPI.createFile(dirPath, tempName);
        if (result.success && result.path) {
            // File watcher will refresh, then we trigger inline rename
            setTimeout(() => {
                this.triggerInlineRename(result.path!, true);
            }, 400);
        } else {
            this.statusBar.showMessage(`Failed to create file: ${result.error}`, 3000);
        }
    }

    private async createNewFolder(dirPath: string): Promise<void> {
        const tempName = 'New Folder';

        const result = await window.electronAPI.createFolder(dirPath, tempName);
        if (result.success && result.path) {
            // File watcher will refresh, then we trigger inline rename
            setTimeout(() => {
                this.triggerInlineRename(result.path!, true);
            }, 400);
        } else {
            this.statusBar.showMessage(`Failed to create folder: ${result.error}`, 3000);
        }
    }

    private async renameItem(itemPath: string): Promise<void> {
        this.triggerInlineRename(itemPath, false);
    }

    private triggerInlineRename(itemPath: string, selectAll: boolean): void {
        // Find the node element by path
        const nodeEls = this.treeContainer?.querySelectorAll('.tree-node');
        if (!nodeEls) return;

        let targetNode: HTMLElement | null = null;
        nodeEls.forEach(el => {
            const nameEl = el.querySelector('.node-name');
            if (nameEl && (el as HTMLElement).dataset.path === itemPath) {
                targetNode = el as HTMLElement;
            }
        });

        // If not found by dataset, search by name matching
        if (!targetNode) {
            const fileName = itemPath.split(/[/\\]/).pop();
            nodeEls.forEach(el => {
                const nameEl = el.querySelector('.node-name');
                if (nameEl && nameEl.textContent === fileName) {
                    targetNode = el as HTMLElement;
                }
            });
        }

        if (!targetNode) {
            this.statusBar.showMessage('Could not find item to rename', 2000);
            return;
        }

        const nameEl = (targetNode as HTMLElement).querySelector('.node-name');
        if (!nameEl) return;

        const oldName = nameEl.textContent || '';
        const parentPath = this.getParentPath(itemPath);

        // Create inline input
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'inline-rename-input';
        input.value = oldName;

        // Replace name with input
        nameEl.textContent = '';
        nameEl.appendChild(input);

        // Focus and select
        input.focus();
        if (selectAll) {
            input.select();
        } else {
            // Select without extension
            const dotIndex = oldName.lastIndexOf('.');
            if (dotIndex > 0) {
                input.setSelectionRange(0, dotIndex);
            } else {
                input.select();
            }
        }

        const commitRename = async () => {
            const newName = input.value.trim();
            input.remove();
            nameEl.textContent = newName || oldName;

            if (!newName || newName === oldName) return;

            const newPath = `${parentPath}${parentPath.includes('/') ? '/' : '\\'}${newName}`;
            const result = await window.electronAPI.renameFile(itemPath, newPath);

            if (result.success) {
                this.statusBar.showMessage(`Renamed to: ${newName}`, 2000);
            } else {
                nameEl.textContent = oldName;
                this.statusBar.showMessage(`Failed to rename: ${result.error}`, 3000);
            }
        };

        const cancelRename = () => {
            input.remove();
            nameEl.textContent = oldName;
        };

        input.addEventListener('blur', () => commitRename());
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                input.blur();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelRename();
            }
            e.stopPropagation();
        });
        input.addEventListener('click', (e) => e.stopPropagation());
    }

    private async deleteItem(path: string): Promise<void> {
        const fileName = path.split(/[/\\]/).pop();
        if (!confirm(`Move "${fileName}" to trash?`)) return;

        const result = await window.electronAPI.deleteFile(path);
        if (result.success) {
            this.statusBar.showMessage(`Deleted: ${fileName}`, 2000);
            // File watcher will auto-refresh
        } else {
            this.statusBar.showMessage(`Failed to delete: ${result.error}`, 3000);
        }
    }

    private async pasteItem(destPath: string): Promise<void> {
        if (!this.clipboard) return;

        const sourcePath = this.clipboard.path;
        const fileName = sourcePath.split(/[/\\\\]/).pop();

        if (this.clipboard.type === 'copy') {
            const result = await window.electronAPI.copyFile(sourcePath, destPath);
            if (result.success) {
                this.statusBar.showMessage(`Copied: ${fileName}`, 2000);
                // File watcher will auto-refresh
            } else {
                this.statusBar.showMessage(`Failed to copy: ${result.error}`, 3000);
            }
        } else {
            // Move file
            const result = await window.electronAPI.moveFile(sourcePath, destPath);
            if (result.success) {
                this.statusBar.showMessage(`Moved: ${fileName}`, 2000);
                this.clipboard = null; // Clear clipboard after cut operation
                // File watcher will auto-refresh
            } else {
                this.statusBar.showMessage(`Failed to move: ${result.error}`, 3000);
            }
        }
    }

    private getParentPath(path: string): string {
        return path.substring(0, path.lastIndexOf(path.includes('/') ? '/' : '\\'));
    }

    private setupDragHandlers(nodeEl: HTMLElement, node: FileNode): void {
        // Drag start - store the dragged item path
        nodeEl.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            this.draggedItemPath = node.path;
            nodeEl.classList.add('dragging');

            // Set drag data
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', node.path);
            }
        });

        // Drag end - cleanup
        nodeEl.addEventListener('dragend', (e) => {
            e.stopPropagation();
            this.draggedItemPath = null;
            nodeEl.classList.remove('dragging');

            // Remove all drop-target classes
            this.treeContainer?.querySelectorAll('.drop-target').forEach(el => {
                el.classList.remove('drop-target');
            });
        });

        // Only directories can be drop targets
        if (node.isDirectory) {
            // Drag over - allow drop
            nodeEl.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.stopPropagation();

                // Don't allow dropping on itself or its children
                if (this.draggedItemPath && !this.isChildPath(this.draggedItemPath, node.path)) {
                    if (e.dataTransfer) {
                        e.dataTransfer.dropEffect = 'move';
                    }
                    nodeEl.classList.add('drop-target');
                }
            });

            // Drag leave - remove visual feedback
            nodeEl.addEventListener('dragleave', (e) => {
                e.stopPropagation();
                nodeEl.classList.remove('drop-target');
            });

            // Drop - move the file/folder
            nodeEl.addEventListener('drop', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                nodeEl.classList.remove('drop-target');

                if (!this.draggedItemPath) return;

                const sourcePath = this.draggedItemPath;
                const destPath = node.path;

                // Don't allow dropping on itself or its parent
                if (sourcePath === destPath || this.isChildPath(sourcePath, destPath)) {
                    return;
                }

                // Don't allow dropping into same parent folder
                const sourceParent = this.getParentPath(sourcePath);
                if (sourceParent === destPath) {
                    return;
                }

                const fileName = sourcePath.split(/[/\\]/).pop();

                try {
                    const result = await window.electronAPI.moveFile(sourcePath, destPath);
                    if (result.success) {
                        this.statusBar.showMessage(`Moved: ${fileName}`, 2000);
                        // File watcher will auto-refresh the tree
                    } else {
                        this.statusBar.showMessage(`Failed to move: ${result.error}`, 3000);
                    }
                } catch (error) {
                    console.error('Drag and drop move failed:', error);
                    this.statusBar.showMessage(`Move failed: ${error}`, 3000);
                }

                this.draggedItemPath = null;
            });
        }
    }

    // Check if targetPath is a child of sourcePath (to prevent dropping folder into itself)
    private isChildPath(sourcePath: string, targetPath: string): boolean {
        const normalizedSource = sourcePath.replace(/\\/g, '/').toLowerCase();
        const normalizedTarget = targetPath.replace(/\\/g, '/').toLowerCase();
        return normalizedTarget.startsWith(normalizedSource + '/');
    }


    private zoomIn(): void {
        if (this.zoomLevel < 2.0) {
            this.zoomLevel = Math.min(2.0, this.zoomLevel + 0.1);
            this.applyZoom();
        }
    }

    private zoomOut(): void {
        if (this.zoomLevel > 0.5) {
            this.zoomLevel = Math.max(0.5, this.zoomLevel - 0.1);
            this.applyZoom();
        }
    }

    private applyZoom(): void {
        if (this.treeContainer) {
            (this.treeContainer.style as any).zoom = this.zoomLevel;
            localStorage.setItem('file-explorer-zoom', this.zoomLevel.toString());
        }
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



        // Empty state open folder button
        const emptyOpenBtn = document.getElementById('btn-open-folder-empty');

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
            nodeEl.setAttribute('draggable', 'true');
            nodeEl.dataset.path = node.path;
            nodeEl.dataset.isDirectory = String(node.isDirectory);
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

                // Add context menu
                nodeEl.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.showContextMenu(e.clientX, e.clientY, node.path, true);
                });

                // Drag and Drop handlers for directories
                this.setupDragHandlers(nodeEl, node);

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

                // Add context menu
                nodeEl.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.showContextMenu(e.clientX, e.clientY, node.path, false);
                });

                // Drag handlers for files (files can only be dragged, not dropped onto)
                this.setupDragHandlers(nodeEl, node);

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
        } else if (this.isAudioFile(fileName)) {
            // Read audio and open as audio tab (simplified HTML5 audio player)
            const result = await window.electronAPI.readBinary(filePath);
            if (result.success && result.data) {
                this.tabManager.openAudioFile(filePath, result.data, result.size || 0);
            } else {
                // USER-FACING ERROR NOTIFICATION
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read audio:', result.error);
            }
        } else if (MarkdownPreview.isMarkdownFile(fileName)) {
            // Read as text but open with markdown preview
            const result = await window.electronAPI.readFile(filePath);
            if (result.success && result.content !== undefined) {
                this.tabManager.openMarkdownFile(filePath, result.content);
            } else {
                this.statusBar.showMessage(`❌ Failed to open ${fileName}: ${result.error || 'Unknown error'}`, 4000);
                console.error('Failed to read markdown:', result.error);
            }
        } else {
            // Check for potentially unsupported files before opening
            const warningInfo = UnsupportedFileWarning.shouldWarn(fileName);

            if (warningInfo) {
                warningInfo.filePath = filePath;
                const choice = await this.unsupportedFileWarning.show(warningInfo);

                if (choice === 'cancel') {
                    return; // User chose not to open
                }
            }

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

    private isAudioFile(fileName: string): boolean {
        const audioExtensions = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.opus', '.wma', '.webm'];
        return audioExtensions.some(ext => fileName.toLowerCase().endsWith(ext));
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

    /**
     * Dispose and cleanup resources
     */
    dispose(): void {
        // Unwatch workspace
        if (this.rootPath) {
            window.electronAPI.unwatchFolder(this.rootPath);
        }

        // Remove context menu
        if (this.contextMenu) {
            this.contextMenu.remove();
            this.contextMenu = null;
        }

        // Clear state
        this.rootPath = null;
        this.tree = [];
        this.clipboard = null;
        this.draggedItemPath = null;

        // Clear tree container
        if (this.treeContainer) {
            this.treeContainer.innerHTML = '';
        }
    }
}
