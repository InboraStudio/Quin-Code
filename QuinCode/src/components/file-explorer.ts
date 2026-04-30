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
    private clipboard: { type: 'copy' | 'cut'; paths: string[] } | null = null;
    private draggedItemPath: string | null = null;
    private zoomLevel: number = 1.0;

    // Multi-selection state
    private selectedPaths: Set<string> = new Set();
    private lastFocusedPath: string | null = null;

    // Hover tracking for smooth animations
    private hoverIndicator: HTMLElement | null = null;
    private boundMouseMoveHandler: ((e: MouseEvent) => void) | null = null;
    private boundMouseLeaveHandler: (() => void) | null = null;
    private lastHoveredNode: HTMLElement | null = null;
    private tooltipElement: HTMLElement | null = null;
    private tooltipTimeout: NodeJS.Timeout | null = null;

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

        // Create hover indicator and setup tracking
        this.createHoverIndicator();
        this.setupHoverTracking();

        // Keyboard navigation
        this.treeContainer?.setAttribute('tabindex', '0'); // Make focusable
        this.treeContainer?.addEventListener('keydown', (e) => this.handleKeyDown(e));

        // Clear selection when clicking empty space
        this.treeContainer?.addEventListener('click', (e) => {
            if (e.target === this.treeContainer) {
                this.clearSelection();
            }
        });
    }

    private createHoverIndicator(): void {
        if (!this.treeContainer) return;

        this.hoverIndicator = document.createElement('div');
        this.hoverIndicator.className = 'tree-hover-indicator';
        this.hoverIndicator.style.display = 'none';
        this.treeContainer.appendChild(this.hoverIndicator);
    }

    private setupHoverTracking(): void {
        if (!this.treeContainer) return;

        this.boundMouseMoveHandler = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            const nodeEl = target.closest('.tree-node') as HTMLElement;

            if (nodeEl && this.treeContainer?.contains(nodeEl)) {
                this.updateHoverIndicator(nodeEl);
            } else {
                this.hideHoverIndicator();
            }
        };

        this.boundMouseLeaveHandler = () => {
            this.hideHoverIndicator();
        };

        this.treeContainer.addEventListener('mousemove', this.boundMouseMoveHandler);
        this.treeContainer.addEventListener('mouseleave', this.boundMouseLeaveHandler);
    }

    private updateHoverIndicator(nodeEl: HTMLElement): void {
        if (!this.hoverIndicator || !this.treeContainer) return;

        // Get node bounds relative to container
        const nodeRect = nodeEl.getBoundingClientRect();
        const containerRect = this.treeContainer.getBoundingClientRect();

        const top = nodeRect.top - containerRect.top + this.treeContainer.scrollTop;
        const height = nodeRect.height;

        // Position the indicator
        this.hoverIndicator.style.display = 'block';
        this.hoverIndicator.style.transform = `translateY(${top}px)`;
        this.hoverIndicator.style.height = `${height}px`;

        // Add active class to node for text styling
        if (this.lastHoveredNode && this.lastHoveredNode !== nodeEl) {
            this.lastHoveredNode.classList.remove('hover-active');
            this.hideTooltip();
        }
        nodeEl.classList.add('hover-active');
        this.lastHoveredNode = nodeEl;

        // Show tooltip after delay (800ms)
        this.showTooltipDelayed(nodeEl);
    }

    private hideHoverIndicator(): void {
        if (this.hoverIndicator) {
            this.hoverIndicator.style.display = 'none';
        }
        if (this.lastHoveredNode) {
            this.lastHoveredNode.classList.remove('hover-active');
            this.lastHoveredNode = null;
        }
        this.hideTooltip();
    }

    private showTooltipDelayed(nodeEl: HTMLElement): void {
        // Clear any existing timeout
        if (this.tooltipTimeout) {
            clearTimeout(this.tooltipTimeout);
        }

        // Set new timeout to show tooltip after 800ms
        this.tooltipTimeout = setTimeout(() => {
            const path = nodeEl.dataset.path;
            if (path) {
                this.showTooltip(nodeEl, path);
            }
        }, 800);
    }

    private showTooltip(nodeEl: HTMLElement, path: string): void {
        if (!this.tooltipElement) {
            this.tooltipElement = document.createElement('div');
            this.tooltipElement.className = 'file-explorer-tooltip';
            document.body.appendChild(this.tooltipElement);
        }

        this.tooltipElement.textContent = path;

        // Position tooltip near the node
        const nodeRect = nodeEl.getBoundingClientRect();
        const tooltipWidth = 400; // Max width estimate
        const screenWidth = window.innerWidth;

        // Try to position to the right first, with less spacing
        let left = nodeRect.right + 5;
        let useLeftSide = false;

        // If not enough space on right, show on left
        if (left + tooltipWidth > screenWidth - 10) {
            left = nodeRect.left - tooltipWidth - 5;
            useLeftSide = true;

            // If still not enough space, show on right anyway but constrained
            if (left < 10) {
                left = nodeRect.right + 5;
                useLeftSide = false;
            }
        }

        this.tooltipElement.style.left = `${left}px`;
        this.tooltipElement.style.top = `${nodeRect.top}px`;
        this.tooltipElement.style.transform = useLeftSide ? 'translateX(0)' : 'translateX(0)';

        // Show tooltip with animation
        requestAnimationFrame(() => {
            this.tooltipElement?.classList.add('visible');
        });
    }

    private hideTooltip(): void {
        if (this.tooltipTimeout) {
            clearTimeout(this.tooltipTimeout);
            this.tooltipTimeout = null;
        }
        if (this.tooltipElement) {
            this.tooltipElement.classList.remove('visible');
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
        // Determine targets: specific context path if not part of selection, or all selected paths
        const targets = this.selectedPaths.has(contextPath)
            ? Array.from(this.selectedPaths)
            : [contextPath];

        try {
            switch (action) {
                case 'new-file':
                    // Always relative to the single context path
                    await this.createNewFile(isDirectory ? contextPath : this.getParentPath(contextPath));
                    break;

                case 'new-folder':
                    // Always relative to the single context path
                    await this.createNewFolder(isDirectory ? contextPath : this.getParentPath(contextPath));
                    break;

                case 'rename':
                    // Rename only works on single item
                    await this.renameItem(contextPath);
                    break;

                case 'delete':
                    const count = targets.length;
                    const confirmMsg = count > 1
                        ? `Move ${count} items to trash?`
                        : `Move "${contextPath.split(/[/\\\\]/).pop()}" to trash?`;

                    if (confirm(confirmMsg)) {
                        let successCount = 0;
                        for (const path of targets) {
                            const result = await window.electronAPI.deleteFile(path);
                            if (result.success) successCount++;
                        }
                        if (successCount > 0) {
                            this.statusBar.showMessage(`Deleted ${successCount} items`, 2000);
                        }
                    }
                    break;

                case 'copy':
                    this.clipboard = { type: 'copy', paths: targets };
                    this.statusBar.showMessage(`Copied ${targets.length} items`, 2000);
                    break;

                case 'cut':
                    this.clipboard = { type: 'cut', paths: targets };
                    this.statusBar.showMessage(`Cut ${targets.length} items`, 2000);
                    break;

                case 'paste':
                    if (this.clipboard && isDirectory) {
                        await this.pasteItem(contextPath);
                    }
                    break;

                case 'copy-path':
                    await navigator.clipboard.writeText(targets.join('\n'));
                    this.statusBar.showMessage('Paths copied to clipboard', 2000);
                    break;

                case 'reveal':
                    for (const path of targets) {
                        await window.electronAPI.showItemInFolder(path);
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
        if (!this.clipboard || !this.clipboard.paths.length) return;

        let successCount = 0;
        let errors: string[] = [];

        for (const sourcePath of this.clipboard.paths) {
            const fileName = sourcePath.split(/[/\\\\]/).pop() || 'unknown';

            if (this.clipboard.type === 'copy') {
                const result = await window.electronAPI.copyFile(sourcePath, destPath);
                if (result.success) successCount++;
                else errors.push(fileName);
            } else {
                // Move file
                const result = await window.electronAPI.moveFile(sourcePath, destPath);
                if (result.success) successCount++;
                else errors.push(fileName);
            }
        }

        if (successCount > 0) {
            this.statusBar.showMessage(`${this.clipboard.type === 'copy' ? 'Copied' : 'Moved'} ${successCount} items`, 2000);
            if (this.clipboard.type === 'cut') {
                this.clipboard = null; // Clear clipboard after cut
            }
        }

        if (errors.length > 0) {
            this.statusBar.showMessage(`Failed to process ${errors.length} items`, 3000);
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

                // If dragging a selected node, drag all selected paths
                // If dragging an unselected node, it becomes the single drag source (and we could select it)
                if (this.selectedPaths.has(node.path)) {
                    const selectedNodes = this.getVisibleNodes().filter(n => this.selectedPaths.has(n.path));
                    e.dataTransfer.setData('application/x-quincode-nodes', JSON.stringify(selectedNodes));
                    // Fallback for visual text
                    e.dataTransfer.setData('text/plain', `${this.selectedPaths.size} files`);
                } else {
                    e.dataTransfer.setData('application/x-quincode-node', JSON.stringify(node));
                    e.dataTransfer.setData('text/plain', node.path);
                }

                // Add simplified file data for split panel drops
                e.dataTransfer.setData('text/plain', JSON.stringify({
                    type: 'file',
                    path: node.path,
                    fileName: node.name,
                    isDirectory: node.isDirectory
                }));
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

                let sources: string[] = [];

                // Check if multiple items were dragged
                if (e.dataTransfer?.types.includes('application/x-quincode-nodes')) {
                    try {
                        const raw = e.dataTransfer.getData('application/x-quincode-nodes');
                        const nodes = JSON.parse(raw);
                        sources = nodes.map((n: any) => n.path);
                    } catch (err) { console.error('Failed to parse dropped nodes', err); }
                }

                // Fallback to single item
                if (sources.length === 0 && this.draggedItemPath) {
                    sources = [this.draggedItemPath];
                }

                if (sources.length === 0) return;

                const destPath = node.path;
                let successCount = 0;
                let failCount = 0;

                // Process only valid moves
                const movesToProcess = sources.filter(sourcePath => {
                    // Don't allow dropping on itself or its parent
                    if (sourcePath === destPath || this.isChildPath(sourcePath, destPath)) return false;

                    // Don't allow dropping into same parent folder
                    const sourceParent = this.getParentPath(sourcePath);
                    if (sourceParent === destPath) return false;

                    return true;
                });

                if (movesToProcess.length === 0) return;

                for (const sourcePath of movesToProcess) {
                    try {
                        const result = await window.electronAPI.moveFile(sourcePath, destPath);
                        if (result.success) successCount++;
                        else failCount++;
                    } catch (err) {
                        console.error('Move failed for ' + sourcePath, err);
                        failCount++;
                    }
                }

                if (successCount > 0) {
                    const msg = successCount === 1
                        ? `Moved: ${movesToProcess[0].split(/[/\\]/).pop()}`
                        : `Moved ${successCount} items`;
                    this.statusBar.showMessage(msg, 2000);
                } else if (failCount > 0) {
                    this.statusBar.showMessage(`Failed to move items`, 3000);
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
            const isSelected = this.selectedPaths.has(node.path);
            nodeEl.className = `tree-node ${node.isDirectory ? 'directory' : 'file'} ${isSelected ? 'active' : ''}`;
            nodeEl.setAttribute('draggable', 'true');
            nodeEl.dataset.path = node.path;
            nodeEl.dataset.isDirectory = String(node.isDirectory);

            if (node.isDirectory) {
                const isExpanded = node.expanded ?? false;
                const folderIcon = this.getFolderIcon(node.name, isExpanded);
                const chevronIcon = isExpanded ? 'icons8-chevron-down-100.png' : 'icons8-chevron-left-100.png';

                nodeEl.innerHTML = `
          <span class="expand-icon"><img src="./utility Icons/${chevronIcon}" class="expand-icon-img" alt="expand"></span>
          <span class="node-icon">${folderIcon}</span>
          <span class="node-name">${node.name}</span>
        `;

                // Expand/Collapse on icon click
                const expandIcon = nodeEl.querySelector('.expand-icon');
                expandIcon?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.toggleExpand(node, nodeEl, depth);
                });

                // Select on node click & Toggle Expand on Single Click
                nodeEl.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.handleNodeClick(node, nodeEl, e);

                    // If simple click (no modifiers), toggle expand
                    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                        this.toggleExpand(node, nodeEl, depth);
                    }
                });

                // Add context menu
                nodeEl.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    // Select if not already selected
                    if (!this.selectedPaths.has(node.path)) {
                        this.handleNodeClick(node, nodeEl, e as unknown as MouseEvent);
                    }
                    this.showContextMenu(e.clientX, e.clientY, node.path, true);
                });

                // Drag and Drop handlers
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

                // Select & Open on single click
                nodeEl.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    this.handleNodeClick(node, nodeEl, e);

                    // If simple click (no modifiers), open the file
                    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
                        await this.openFile(node.path, node.name);
                    }
                });

                // Add context menu
                nodeEl.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!this.selectedPaths.has(node.path)) {
                        this.handleNodeClick(node, nodeEl, e as unknown as MouseEvent);
                    }
                    this.showContextMenu(e.clientX, e.clientY, node.path, false);
                });

                // Drag handlers
                this.setupDragHandlers(nodeEl, node);

                container.appendChild(nodeEl);
            }
        });
    }

    private toggleExpand(node: FileNode, nodeEl: HTMLElement, depth: number): void {
        node.expanded = !node.expanded;
        this.render(); // Re-render to update tree safely
    }

    private handleNodeClick(node: FileNode, nodeEl: HTMLElement, e: MouseEvent): void {
        if (e.ctrlKey || e.metaKey) {
            // Toggle selection
            if (this.selectedPaths.has(node.path)) {
                this.selectedPaths.delete(node.path);
            } else {
                this.selectedPaths.add(node.path);
                this.lastFocusedPath = node.path;
            }
        } else if (e.shiftKey && this.lastFocusedPath) {
            // Range selection
            const visibleNodes = this.getVisibleNodes();
            const lastIdx = visibleNodes.findIndex(n => n.path === this.lastFocusedPath);
            const currIdx = visibleNodes.findIndex(n => n.path === node.path);

            if (lastIdx !== -1 && currIdx !== -1) {
                const start = Math.min(lastIdx, currIdx);
                const end = Math.max(lastIdx, currIdx);

                // Clear and select range
                // Optional: Keep existing selection or clear? Standard is clear others.
                if (!e.ctrlKey) this.selectedPaths.clear();

                for (let i = start; i <= end; i++) {
                    this.selectedPaths.add(visibleNodes[i].path);
                }
            }
        } else {
            // Single selection
            this.selectedPaths.clear();
            this.selectedPaths.add(node.path);
            this.lastFocusedPath = node.path;
        }

        this.updateSelectionVisuals();
    }

    private updateSelectionVisuals(): void {
        const nodes = this.treeContainer?.querySelectorAll('.tree-node');
        nodes?.forEach(el => {
            const path = (el as HTMLElement).dataset.path;
            if (path && this.selectedPaths.has(path)) {
                el.classList.add('active');
            } else {
                el.classList.remove('active');
            }
        });
    }

    private clearSelection(): void {
        this.selectedPaths.clear();
        this.updateSelectionVisuals();
    }

    private getVisibleNodes(): FileNode[] {
        const visibleNodes: FileNode[] = [];
        const traverse = (nodes: FileNode[]) => {
            nodes.forEach(node => {
                visibleNodes.push(node);
                if (node.isDirectory && node.expanded && node.children) {
                    traverse(node.children);
                }
            });
        };
        traverse(this.tree);
        return visibleNodes;
    }

    private handleKeyDown(e: KeyboardEvent): void {
        if (!this.lastFocusedPath) return;

        const visibleNodes = this.getVisibleNodes();
        const currentIndex = visibleNodes.findIndex(n => n.path === this.lastFocusedPath);

        if (currentIndex === -1) return;

        let nextIndex = currentIndex;

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                nextIndex = Math.min(currentIndex + 1, visibleNodes.length - 1);
                break;
            case 'ArrowUp':
                e.preventDefault();
                nextIndex = Math.max(currentIndex - 1, 0);
                break;
            case 'ArrowRight':
                e.preventDefault();
                if (visibleNodes[currentIndex].isDirectory && !visibleNodes[currentIndex].expanded) {
                    visibleNodes[currentIndex].expanded = true;
                    this.render();
                    return;
                }
                break;
            case 'ArrowLeft':
                e.preventDefault();
                if (visibleNodes[currentIndex].isDirectory && visibleNodes[currentIndex].expanded) {
                    visibleNodes[currentIndex].expanded = false;
                    this.render();
                    return;
                }
                // Go to parent logic could go here
                break;
            case 'Enter':
                e.preventDefault();
                const node = visibleNodes[currentIndex];
                if (node.isDirectory) {
                    node.expanded = !node.expanded;
                    this.render();
                } else {
                    this.openFile(node.path, node.name);
                }
                return;
        }

        if (nextIndex !== currentIndex) {
            const nextNode = visibleNodes[nextIndex];

            if (e.shiftKey) {
                // Expand selection
                this.selectedPaths.add(nextNode.path);
            } else {
                // Move selection
                this.selectedPaths.clear();
                this.selectedPaths.add(nextNode.path);
            }

            this.lastFocusedPath = nextNode.path;
            this.updateSelectionVisuals();

            // Scroll into view
            const nextEl = this.treeContainer?.querySelector(`[data-path="${nextNode.path.replace(/\\/g, '\\\\')}"]`);
            nextEl?.scrollIntoView({ block: 'nearest' });
        }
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
        // Remove hover tracking event listeners
        if (this.boundMouseMoveHandler && this.treeContainer) {
            this.treeContainer.removeEventListener('mousemove', this.boundMouseMoveHandler);
            this.boundMouseMoveHandler = null;
        }
        if (this.boundMouseLeaveHandler && this.treeContainer) {
            this.treeContainer.removeEventListener('mouseleave', this.boundMouseLeaveHandler);
            this.boundMouseLeaveHandler = null;
        }

        // Remove hover indicator
        this.hoverIndicator?.remove();
        this.hoverIndicator = null;
        this.lastHoveredNode = null;

        // Remove tooltip
        if (this.tooltipTimeout) {
            clearTimeout(this.tooltipTimeout);
            this.tooltipTimeout = null;
        }
        this.tooltipElement?.remove();
        this.tooltipElement = null;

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
