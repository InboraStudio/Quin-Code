export class DiscordRPC {
    private static instance: DiscordRPC;
    private isConnected: boolean = false;
    private isConnecting: boolean = false;
    private onStatusChangeCallbacks: ((status: string) => void)[] = [];
    private startTimestamp: number;
    private currentWorkspace: string | null = null;

    private constructor() {
        this.startTimestamp = Date.now();
    }

    static getInstance(): DiscordRPC {
        if (!DiscordRPC.instance) {
            DiscordRPC.instance = new DiscordRPC();
        }
        return DiscordRPC.instance;
    }

    async connect(): Promise<boolean> {
        if (this.isConnected || this.isConnecting) return this.isConnected;

        this.isConnecting = true;
        this.notifyStatusChange('connecting');

        try {
            const success = await window.electronAPI.discord.connect();
            this.isConnected = success;
            if (success) {
                // Reset timestamp on fresh connection if desired, or keep app start time.
                // keeping app start time is more standard for "Time Elapsed" in IDEs.
                this.notifyStatusChange('connected');
            } else {
                this.notifyStatusChange('disconnected');
            }
        } catch (error) {
            console.error('Failed to connect to Discord:', error);
            this.isConnected = false;
            this.notifyStatusChange('disconnected');
        } finally {
            this.isConnecting = false;
        }

        return this.isConnected;
    }

    async disconnect(): Promise<void> {
        if (!this.isConnected) return;

        try {
            await window.electronAPI.discord.disconnect();
            this.isConnected = false;
            this.notifyStatusChange('disconnected');
        } catch (error) {
            console.error('Failed to disconnect from Discord:', error);
        }
    }

    async updateActivity(filename: string, details?: string, workspace?: string): Promise<void> {
        if (!this.isConnected) return;

        try {
            // Update workspace state if provided
            if (workspace) {
                this.currentWorkspace = workspace;
            }

            // Determine file extension for icon
            const ext = filename ? filename.split('.').pop()?.toLowerCase() || 'text' : 'text';

            // Map common extensions to likely asset keys based on Richicons (user provided)
            let iconKey = ext;

            // Extensive mapping based on Richicons file list
            const iconMappings: Record<string, string> = {
                // Languages
                'ts': 'typescript',
                'tsx': 'reactts',
                'js': 'javascript',
                'jsx': 'reactjs',
                'py': 'python',
                'rb': 'ruby',
                'rs': 'rust',
                'cs': 'c_',
                'go': 'go',
                'java': 'java',
                'c': 'c',
                'cpp': 'cpp',
                'h': 'cheader',
                'hpp': 'hpp',
                'html': 'html',
                'css': 'css',
                'scss': 'scss',
                'sass': 'sass',
                'less': 'less',
                'json': 'json',
                'md': 'markdown',
                'xml': 'xml',
                'yaml': 'yaml',
                'yml': 'yaml',
                'sql': 'sql',
                'php': 'php',
                'dart': 'dartlang',
                'lua': 'lua',
                'vue': 'vue',
                'svelte': 'svelte',
                'svg': 'svg',
                'pdf': 'pdf',
                'txt': 'txt',
                'bat': 'bat',
                'sh': 'shell',
                'bash': 'shell',
                'zsh': 'shell',
                'ps1': 'powershell',
                'fs': 'fsharp',
                'kt': 'kotlin',
                'kts': 'kotlin',
                'swift': 'swift',
                'r': 'r',
                'pl': 'perl',
                'pm': 'perl',
                'ex': 'elixir',
                'exs': 'elixir',
                'elm': 'elm',
                'erl': 'erlang',
                'hs': 'haskell',
                'clj': 'clojure',
                'scala': 'scala',
                'jl': 'julia',
                'nim': 'nim',
                'zig': 'zig',
                'sol': 'sol',
                'prisma': 'prisma',
                'graphql': 'graphql',
                'gql': 'graphql',
                'tex': 'latex',
                'vb': 'vb',
                'diff': 'diff',
                'lock': 'lock',
                'rst': 'restructuredtext',
                'csv': 'csv',
                'toml': 'toml',
                'ini': 'ini',
                'conf': 'conf',
                'env': 'env',
                'ipynb': 'jupyter_notebook',
                'cu': 'cuda',
                'cuh': 'cuda',
                'asm': 'assembly',
                's': 'assembly',

                // Frameworks/Tools
                'dockerfile': 'docker',
                'vagrantfile': 'vagrant',
                'jenkinsfile': 'jenkins',
                'code-workspace': 'codeworkspace',
                'csproj': 'csproj',
                'sln': 'sln',
                'zip': 'zip',
                'tar': 'zip',
                'gz': 'zip',
                'rar': 'zip',
                '7z': 'zip',

                // Unity/Game Dev
                'meta': 'meta',
                'asset': 'asset',
                'unity': 'unity3d',
                'shader': 'shader',
                'cginc': 'shader',
                'tres': 'tres',
                'tscn': 'tscn',
                'gd': 'godot'
            };

            const lowerFilename = filename ? filename.toLowerCase() : '';
            // Specific filename overrides
            if (lowerFilename === 'package.json') iconKey = 'node_js';
            else if (lowerFilename === 'tsconfig.json') iconKey = 'tsconfig';
            else if (lowerFilename === 'jsconfig.json') iconKey = 'js';
            else if (lowerFilename === 'vite.config.ts' || lowerFilename === 'vite.config.js') iconKey = 'vite';
            else if (lowerFilename === 'next.config.js') iconKey = 'nextconfig';
            else if (lowerFilename === 'tailwind.config.js') iconKey = 'tailwind';
            else if (lowerFilename === 'babel.config.js' || lowerFilename === 'babel.config.json' || lowerFilename === '.babelrc') iconKey = 'babel';
            else if (lowerFilename === '.gitignore') iconKey = 'git';
            else if (lowerFilename === '.npmrc') iconKey = 'npm';
            else if (lowerFilename === 'dockerfile') iconKey = 'docker';
            else if (iconMappings[ext]) {
                iconKey = iconMappings[ext];
            } else {
                // Heuristic: if unknown extension, default to 'text' as a safe bet for code files, 
                // assuming 'text' icon exists. If not, it falls back to app icon.
                iconKey = 'text';
            }

            // Readable names for hover text - specific request: "on language it showd tell languare"
            const languageLabels: Record<string, string> = {
                'typescript': 'TypeScript',
                'reactts': 'TypeScript React',
                'javascript': 'JavaScript',
                'reactjs': 'JavaScript React',
                'python': 'Python',
                'ruby': 'Ruby',
                'rust': 'Rust',
                'c_': 'C#',
                'go': 'Go',
                'java': 'Java',
                'c': 'C',
                'cpp': 'C++',
                'cheader': 'C Header',
                'hpp': 'C++ Header',
                'html': 'HTML',
                'css': 'CSS',
                'scss': 'SCSS',
                'sass': 'Sass',
                'less': 'Less',
                'json': 'JSON',
                'markdown': 'Markdown',
                'xml': 'XML',
                'yaml': 'YAML',
                'sql': 'SQL',
                'php': 'PHP',
                'dart': 'Dart',
                'lua': 'Lua',
                'vue': 'Vue',
                'svelte': 'Svelte',
                'docker': 'Dockerfile',
                'git': 'Git',
                'npm': 'NPM',
                'node_js': 'Node.js',
                'shell': 'Shell Script',
                'powershell': 'PowerShell',
                'text': 'Text',
                'godot': 'Godot',
                'shader': 'Shader',
                'unity3d': 'Unity',
                'vite': 'Vite',
                'tailwind': 'Tailwind CSS',
                'nextconfig': 'Next.js',
                'tsconfig': 'TSConfig',
                'babel': 'Babel',
                'jupyter_notebook': 'Jupyter Notebook',
                'cuda': 'CUDA',
                'assembly': 'Assembly' // Override binary icon to say Assembly for now since we mapped asm -> binary
            };

            // Format strings to match the user's request:
            // Large Image Text: just the language name (e.g. "TypeScript")
            let langName = languageLabels[iconKey];

            // If we don't have a label (e.g. unknown extension falling back to text), use extension name
            if (!langName) {
                if (iconKey === 'text' && ext !== 'txt') {
                    langName = ext.toUpperCase(); // e.g. "ASM" or "MYLANG"
                } else {
                    langName = filename ? ext.toUpperCase() : 'File';
                }
            }

            // Special case overrides for nicely formatted names of unmapped extensions
            if (ext === 'asm' || ext === 's') langName = 'Assembly';

            // Details: "Editing [filename]" (+ line info if present)
            let lineInfo = '';
            if (details && details.includes('Line')) {
                // Extract "Line X, Col Y" part if user passes it in 'details'
                // The user's mock showed "Editing bootstrap_chaos.asm Line..."
                // existing 'details' arg seems to be just "Line X, Col Y" based on usage? 
                // Let's assume 'details' IS the string "Line X, Col Y" or null.
                // The previous code did: `if (details && details.includes('Line'))`
                lineInfo = ` ${details}`;
            }

            const fileText = filename ? `File ${filename}` : 'Idle';

            // State: "Workspace [WorkspaceName]"
            const workspaceName = this.currentWorkspace || 'No Workspace';
            const stateText = `Workspace ${workspaceName}`;

            // Small Image Text: "Quin Code"
            const smallHoverText = 'Quin Code';

            await window.electronAPI.discord.setActivity({
                details: fileText,
                state: stateText,
                largeImageKey: iconKey,
                largeImageText: langName,
                smallImageKey: 'quin_code', // Ensuring this matches user's request "quin logo in small"
                smallImageText: smallHoverText,
                startTimestamp: this.startTimestamp
            });
        } catch (error) {
            console.error('Failed to update activity:', error);
        }
    }

    onStatusChange(callback: (status: string) => void): void {
        this.onStatusChangeCallbacks.push(callback);
    }

    private notifyStatusChange(status: string): void {
        this.onStatusChangeCallbacks.forEach(cb => cb(status));
    }

    getStatus(): string {
        if (this.isConnecting) return 'connecting';
        if (this.isConnected) return 'connected';
        return 'disconnected';
    }
}
