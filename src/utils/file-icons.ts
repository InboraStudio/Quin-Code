// Shared File Icon Utilities
// Centralized icon mappings for file explorer and tabs

interface IconMap {
    [key: string]: string;
}

interface FolderIconMap {
    [key: string]: {
        closed: string;
        open: string;
    };
}

const FILE_ICON_MAP: IconMap = {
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

    // 3D Models
    'obj': 'icons8-3d-object-100.png',
    'fbx': 'icons8-3d-object-100.png',
    'gltf': 'icons8-3d-object-100.png',
    'glb': 'icons8-3d-object-100.png',
    'dae': 'icons8-3d-object-100.png',
    'stl': 'icons8-3d-object-100.png',

    // Archives
    'zip': 'icons8-zip-100.png',
    'rar': 'icons8-box-100.png',
    'tar': 'icons8-box-100.png',
    'gz': 'icons8-box-100.png',
    '7z': 'icons8-box-100.png',

    // Lock files
    'lock': 'icons8-lock-100.png'
};

const FOLDER_ICON_MAP: FolderIconMap = {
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

const ICON_BASE_PATH = './utility Icons/';
const DEFAULT_FILE_ICON = 'icons8-file-100.png';
const DEFAULT_FOLDER_ICON = {
    closed: 'icons8-folder-100.png',
    open: 'icons8-opened-folder-100.png'
};

/**
 * Get the icon HTML for a file based on its name
 * @param fileName - The name of the file
 * @returns HTML string with img tag
 */
export function getFileIcon(fileName: string): string {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    const lowerName = fileName.toLowerCase();

    // Check for special file names first
    if (FILE_ICON_MAP[lowerName]) {
        return `<img src="${ICON_BASE_PATH}${FILE_ICON_MAP[lowerName]}" class="file-type-icon" alt="${fileName}">`;
    }

    // Check by extension
    const iconFile = FILE_ICON_MAP[ext] || DEFAULT_FILE_ICON;
    return `<img src="${ICON_BASE_PATH}${iconFile}" class="file-type-icon" alt="${fileName}">`;
}

/**
 * Get the icon HTML for a folder based on its name and expanded state
 * @param folderName - The name of the folder
 * @param isExpanded - Whether the folder is currently expanded
 * @returns HTML string with img tag
 */
export function getFolderIcon(folderName: string, isExpanded: boolean): string {
    const lowerName = folderName.toLowerCase();
    const icons = FOLDER_ICON_MAP[lowerName] || DEFAULT_FOLDER_ICON;
    const iconFile = isExpanded ? icons.open : icons.closed;

    return `<img src="${ICON_BASE_PATH}${iconFile}" class="folder-type-icon" alt="${folderName}">`;
}
