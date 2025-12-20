// File Explorer - Tree view for files and folders

import { TabManager } from './tabs';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';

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
    private treeContainer: HTMLElement | null = null;
    private rootPath: string | null = null;
    private tree: FileNode[] = [];

    constructor(tabManager: TabManager, imagePreview: ImagePreview, binaryViewer: BinaryViewer) {
        this.tabManager = tabManager;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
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

                // Toggle expand on click
                nodeEl.addEventListener('click', (e) => {
                    e.stopPropagation();
                    node.expanded = !node.expanded;
                    this.render();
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
        // Check if it's a binary file
        if (BinaryViewer.isBinaryFile(fileName)) {
            // Read binary and open as binary tab
            const result = await window.electronAPI.readBinary(filePath);
            if (result.success && result.data) {
                this.tabManager.openBinaryFile(filePath, result.data, result.size || 0);
            } else {
                console.error('Failed to read binary:', result.error);
            }
        } else if (ImagePreview.isImageFile(fileName)) {
            // Read image and open as image tab
            const result = await window.electronAPI.readImage(filePath);
            if (result.success && result.dataUrl) {
                this.tabManager.openImageFile(filePath, result.dataUrl, result.size || 0);
            } else {
                console.error('Failed to read image:', result.error);
            }
        } else if (ImagePreview.isPdfFile(fileName)) {
            // Read PDF and open as PDF tab
            const result = await window.electronAPI.readBinary(filePath);
            if (result.success && result.data) {
                this.tabManager.openPdfFile(filePath, result.data, result.size || 0);
            } else {
                console.error('Failed to read PDF:', result.error);
            }
        } else {
            // Open with text editor
            const result = await window.electronAPI.readFile(filePath);
            if (result.success && result.content !== undefined) {
                this.tabManager.openFile(filePath, result.content);
            } else {
                console.error('Failed to read file:', result.error);
            }
        }
    }

    private getFileIcon(fileName: string): string {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        const lowerName = fileName.toLowerCase();

        // Icon mapping for special files and extensions
        const iconMap: Record<string, string> = {
            // Special files
            'readme.md': 'icons8-folded-booklet-100.png',
            'license': 'icons8-certificate-100.png',
            'license.md': 'icons8-certificate-100.png',
            '.gitignore': 'icons8-github-100.png',
            'dockerfile': 'icons8-docker-100.png',
            'package.json': 'icons8-box-100.png',
            'package-lock.json': 'icons8-padlock-100.png',
            'tsconfig.json': 'icons8-settings-100.png',
            'tsconfig.node.json': 'icons8-settings-100.png',
            'vite.config.ts': 'icons8-lightning-bolt-100.png',
            'vite.config.js': 'icons8-lightning-bolt-100.png',
            '.env': 'icons8-security-configuration-100.png',

            // Code files
            'ts': 'icons8-code-file-100.png',
            'tsx': 'icons8-code-file-100.png',
            'js': 'icons8-source-code-100.png',
            'jsx': 'icons8-source-code-100.png',
            'py': 'icons8-programming-100.png',
            'java': 'icons8-programming-100.png',
            'c': 'icons8-code-100.png',
            'cpp': 'icons8-code-100.png',
            'cc': 'icons8-code-100.png',
            'cxx': 'icons8-code-100.png',
            'h': 'icons8-code-file-100.png',
            'hpp': 'icons8-code-file-100.png',
            'cs': 'icons8-code-100.png',
            'go': 'icons8-code-100.png',
            'rs': 'icons8-code-100.png',
            'rb': 'icons8-code-100.png',
            'php': 'icons8-code-100.png',

            // Markup & Styles
            'html': 'icons8-web-design-100.png',
            'htm': 'icons8-web-design-100.png',
            'css': 'icons8-edit-image-100.png',
            'scss': 'icons8-edit-image-100.png',
            'sass': 'icons8-edit-image-100.png',
            'less': 'icons8-edit-image-100.png',
            'xml': 'icons8-code-file-100.png',
            'svg': 'icons8-image-100.png',

            // Data files
            'json': 'icons8-document-100.png',
            'yaml': 'icons8-document-100.png',
            'yml': 'icons8-document-100.png',
            'toml': 'icons8-document-100.png',
            'ini': 'icons8-document-100.png',
            'cfg': 'icons8-control-panel-100.png',
            'sql': 'icons8-database-administrator-100.png',

            // Documentation
            'md': 'icons8-note-100.png',
            'txt': 'icons8-file-100.png',
            'log': 'icons8-file-100.png',
            'pdf': 'icons8-pdf-100.png',

            // Scripts
            'sh': 'icons8-console-100.png',
            'bash': 'icons8-console-100.png',
            'zsh': 'icons8-console-100.png',
            'ps1': 'icons8-console-100.png',
            'bat': 'icons8-console-100.png',
            'cmd': 'icons8-console-100.png',

            // Images
            'png': 'icons8-picture-100.png',
            'jpg': 'icons8-picture-100.png',
            'jpeg': 'icons8-picture-100.png',
            'gif': 'icons8-picture-100.png',
            'webp': 'icons8-picture-100.png',
            'ico': 'icons8-image-file-100.png',

            // Archives
            'zip': 'icons8-zip-100.png',
            'rar': 'icons8-box-100.png',
            'tar': 'icons8-box-100.png',
            'gz': 'icons8-box-100.png',
            '7z': 'icons8-box-100.png',

            // Lock files
            'lock': 'icons8-lock-100.png'
        };

        // Check for special file names first
        if (iconMap[lowerName]) {
            return `<img src="./utility Icons/${iconMap[lowerName]}" class="file-type-icon" alt="${fileName}">`;
        }

        // Check by extension
        const iconFile = iconMap[ext] || 'icons8-file-100.png';
        return `<img src="./utility Icons/${iconFile}" class="file-type-icon" alt="${fileName}">`;
    }

    private getFolderIcon(folderName: string, isExpanded: boolean): string {
        const lowerName = folderName.toLowerCase();

        // Icon mapping for special folder types
        const folderIconMap: Record<string, { closed: string; open: string }> = {
            'src': {
                closed: 'icons8-source-code-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'components': {
                closed: 'icons8-puzzle-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'node_modules': {
                closed: 'icons8-box-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'dist': {
                closed: 'icons8-archive-folder-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'build': {
                closed: 'icons8-archive-folder-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'public': {
                closed: 'icons8-globe-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'assets': {
                closed: 'icons8-pictures-folder-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'images': {
                closed: 'icons8-pictures-folder-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'img': {
                closed: 'icons8-pictures-folder-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'styles': {
                closed: 'icons8-design-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'css': {
                closed: 'icons8-design-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'utils': {
                closed: 'icons8-tools-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'lib': {
                closed: 'icons8-administrative-tools-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'libs': {
                closed: 'icons8-administrative-tools-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'core': {
                closed: 'icons8-processor-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'electron': {
                closed: 'icons8-laptop-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'docs': {
                closed: 'icons8-documents-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'documentation': {
                closed: 'icons8-documents-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'tests': {
                closed: 'icons8-tasks-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'test': {
                closed: 'icons8-tasks-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'config': {
                closed: 'icons8-control-panel-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'server': {
                closed: 'icons8-server-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'api': {
                closed: 'icons8-web-analytics-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'database': {
                closed: 'icons8-database-administrator-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            'db': {
                closed: 'icons8-database-administrator-100.png',
                open: 'icons8-opened-folder-100.png'
            },
            '.git': {
                closed: 'icons8-github-100.png',
                open: 'icons8-github-100.png'
            },
            '.vscode': {
                closed: 'icons8-settings-100.png',
                open: 'icons8-settings-100.png'
            }
        };

        const icons = folderIconMap[lowerName] || {
            closed: 'icons8-folder-100.png',
            open: 'icons8-opened-folder-100.png'
        };

        const iconFile = isExpanded ? icons.open : icons.closed;
        return `<img src="./utility Icons/${iconFile}" class="folder-type-icon" alt="${folderName}">`;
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
            this.setWorkspaceLineCount(0);
            return;
        }

        try {
            const lineCount = await window.electronAPI.getWorkspaceLineCount(this.rootPath);
            this.setWorkspaceLineCount(lineCount);
        } catch (error) {
            console.error('Failed to get workspace line count:', error);
            this.setWorkspaceLineCount(0);
        }
    }

    private setWorkspaceLineCount(count: number): void {
        const textEl = document.getElementById('workspace-lines-text');
        if (textEl) {
            textEl.textContent = count > 0 ? `${count.toLocaleString()} lines` : 'No workspace';
        }
    }
}
