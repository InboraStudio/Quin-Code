// Unsupported File Warning Component - VS Code-style warning dialog
// Shows a warning when opening potentially unsupported or binary files

export interface WarningInfo {
    fileName: string;
    filePath: string;
    reason: string;
    description: string;
    fileSize?: number;
    warningType: 'binary' | 'large' | 'unknown' | 'system';
}

export class UnsupportedFileWarning {
    private container: HTMLElement | null = null;
    private resolvePromise: ((value: 'open' | 'cancel') => void) | null = null;
    private boundKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

    // KNOWN TEXT/CODE file extensions that should open WITHOUT warning
    // Everything NOT in this list will trigger a warning
    static readonly KNOWN_TEXT_EXTENSIONS = new Set([
        // Programming languages
        'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts',
        'py', 'pyw', 'pyi', 'pyx',
        'java', 'kt', 'kts', 'scala', 'groovy', 'gradle',
        'c', 'h', 'cpp', 'hpp', 'cc', 'hh', 'cxx', 'hxx', 'c++', 'h++',
        'cs', 'fs', 'fsx', 'fsi', 'vb', 'vbs',
        'go', 'rs', 'swift', 'dart', 'r', 'rmd',
        'rb', 'rbw', 'rake', 'gemspec',
        'php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'phps',
        'pl', 'pm', 'pod', 't', 'cgi',
        'lua', 'luau',
        'sh', 'bash', 'zsh', 'fish', 'ksh', 'csh', 'tcsh',
        'ps1', 'psm1', 'psd1', 'ps1xml',
        'bat', 'cmd',
        'asm', 's', 'nasm',
        'f', 'f90', 'f95', 'f03', 'f08', 'for', 'ftn',
        'cob', 'cbl', 'cpy',
        'pas', 'pp', 'inc',
        'ex', 'exs', 'erl', 'hrl',
        'hs', 'lhs', 'elm',
        'ml', 'mli', 'mll', 'mly',
        'clj', 'cljs', 'cljc', 'edn',
        'lisp', 'lsp', 'cl', 'fasl',
        'scm', 'ss', 'rkt',
        'v', 'sv', 'svh', 'vhd', 'vhdl',
        'zig', 'nim', 'cr', 'jl',

        // Web & markup
        'html', 'htm', 'xhtml', 'shtml',
        'css', 'scss', 'sass', 'less', 'styl', 'stylus',
        'xml', 'xsl', 'xslt', 'xsd', 'dtd',
        'svg', 'mathml',
        'vue', 'svelte', 'astro',
        'hbs', 'handlebars', 'mustache', 'ejs', 'pug', 'jade', 'haml', 'slim',
        'jsp', 'jspx', 'asp', 'aspx', 'ascx', 'cshtml', 'razor',
        'twig', 'blade', 'erb', 'rhtml',
        'wxml', 'wxss', 'axml',

        // Data & config
        'json', 'json5', 'jsonc', 'jsonl', 'ndjson', 'geojson',
        'yaml', 'yml',
        'toml', 'ini', 'cfg', 'conf', 'config', 'properties',
        'env', 'envrc',
        'editorconfig', 'gitignore', 'gitattributes', 'gitmodules',
        'dockerignore', 'npmignore', 'eslintignore', 'prettierignore',
        'htaccess', 'htpasswd',
        'csv', 'tsv', 'tab',
        'sql', 'mysql', 'pgsql', 'plsql', 'sqlite',
        'graphql', 'gql',
        'proto', 'protobuf',
        'thrift', 'avsc', 'avro',

        // Documentation
        'md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx',
        'txt', 'text', 'log', 'readme', 'changelog', 'license', 'authors', 'contributors',
        'rst', 'rest',
        'adoc', 'asciidoc', 'asc',
        'tex', 'latex', 'ltx', 'sty', 'cls', 'bib', 'bibtex',
        'org', 'wiki',
        'pod', 'man', 'roff', 'groff', 'nroff', 'troff',

        // Build & package
        'makefile', 'mk', 'mak', 'cmake', 'cmake.in',
        'rake', 'rakefile',
        'gemfile', 'podfile', 'fastfile', 'appfile', 'matchfile',
        'dockerfile', 'containerfile',
        'vagrantfile', 'berksfile', 'cheffile',
        'procfile', 'brewfile',
        'csproj', 'vbproj', 'fsproj', 'sln', 'proj', 'targets', 'props',
        'vcxproj', 'vcproj',
        'pbxproj', 'xcscheme', 'xcconfig', 'plist',
        'ant', 'ivy', 'pom',
        'sbt', 'cabal', 'stack',
        'cargo', 'workspace',
        'mix', 'rebar',
        'dub', 'lein', 'deps', 'shadow-cljs',
        'project', 'csproj', 'fsproj',
        'bazel', 'buck', 'pants', 'please',
        'nx', 'turbo',

        // Editor & IDE configs
        'eslintrc', 'prettierrc', 'babelrc', 'browserslistrc',
        'tsconfig', 'jsconfig', 'tslint', 'jshintrc', 'jslintrc',
        'stylelintrc', 'htmlhintrc', 'markdownlintrc',
        'rubocop', 'shellcheckrc', 'pylintrc', 'flake8',
        'clang-format', 'clang-tidy',
        'code-workspace', 'sublime-project', 'sublime-workspace',
        'tmpreferences', 'tmtheme', 'tmsnippet', 'tmlanguage',

        // Other text formats
        'diff', 'patch',
        'ics', 'ical', 'ifb', 'vcf', 'vcard',
        'rtf',
        'm3u', 'm3u8', 'pls', 'asx', 'xspf',
        'srt', 'vtt', 'sub', 'ass', 'ssa', 'lrc',
        'nfo', 'diz', 'ans',
        'reg',
        'awk', 'sed', 'm4',

        // Lock files (often large but text)
        'lock'
    ]);

    // Large file threshold (2MB for text files)
    static readonly LARGE_TEXT_THRESHOLD = 2 * 1024 * 1024;

    constructor() {
        // Container created on demand
    }

    init(): void {
        this.createContainer();
    }

    private createContainer(): void {
        if (this.container) return;

        this.container = document.createElement('div');
        this.container.id = 'unsupported-file-warning';
        this.container.className = 'unsupported-file-warning hidden';
        this.container.innerHTML = `
            <div class="ufw-overlay"></div>
            <div class="ufw-dialog">
                <div class="ufw-header">
                    <span class="material-icons ufw-warning-icon">warning</span>
                    <span class="ufw-title">File Warning</span>
                </div>
                <div class="ufw-content">
                    <div class="ufw-filename"></div>
                    <div class="ufw-reason"></div>
                    <div class="ufw-description"></div>
                </div>
                <div class="ufw-actions">
                    <button class="ufw-btn ufw-btn-cancel">Cancel</button>
                    <button class="ufw-btn ufw-btn-open">Open Anyway</button>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        if (!this.container) return;

        const overlay = this.container.querySelector('.ufw-overlay');
        const cancelBtn = this.container.querySelector('.ufw-btn-cancel');
        const openBtn = this.container.querySelector('.ufw-btn-open');

        overlay?.addEventListener('click', () => this.handleChoice('cancel'));
        cancelBtn?.addEventListener('click', () => this.handleChoice('cancel'));
        openBtn?.addEventListener('click', () => this.handleChoice('open'));
    }

    /**
     * Check if a file should trigger a warning
     * Uses DYNAMIC detection - warns about ANY extension not in the known text list
     */
    static shouldWarn(fileName: string, fileSize?: number): WarningInfo | null {
        const parts = fileName.split('.');
        const ext = parts.length > 1 ? parts.pop()?.toLowerCase() || '' : '';
        const name = fileName.toLowerCase();
        const baseName = parts.join('.').toLowerCase();

        // Check for large text files first (even known extensions)
        if (fileSize && fileSize > UnsupportedFileWarning.LARGE_TEXT_THRESHOLD) {
            const sizeMB = (fileSize / (1024 * 1024)).toFixed(2);
            return {
                fileName,
                filePath: '',
                reason: 'Large File',
                description: `This file is ${sizeMB}MB. Opening large files may affect editor performance.`,
                fileSize,
                warningType: 'large'
            };
        }

        // Check for hidden/system files (files starting with .)
        if (name.startsWith('.') && !ext) {
            return {
                fileName,
                filePath: '',
                reason: 'Hidden/Config File',
                description: 'This file has no extension. It may contain binary data or special configurations.',
                warningType: 'system'
            };
        }

        // No extension at all
        if (!ext && name.length > 0 && !name.startsWith('.')) {
            return {
                fileName,
                filePath: '',
                reason: 'No File Extension',
                description: 'This file has no extension. It may be a binary file or have unknown content that the editor cannot display properly.',
                warningType: 'unknown'
            };
        }

        // Check if extension is in the known text list
        // Also check base name for files like "Makefile", "Dockerfile", etc.
        if (ext && !UnsupportedFileWarning.KNOWN_TEXT_EXTENSIONS.has(ext)) {
            // Check if the base name itself is a known config file
            const knownBaseNames = ['makefile', 'dockerfile', 'gemfile', 'rakefile', 'podfile',
                'vagrantfile', 'procfile', 'brewfile', 'fastfile', 'appfile',
                'guardfile', 'berksfile', 'cakefile', 'gruntfile', 'gulpfile',
                'jakefile', 'justfile', 'taskfile', 'snapfile', 'steepfile'];

            if (knownBaseNames.includes(baseName) || knownBaseNames.includes(name)) {
                return null; // Known config file
            }

            return {
                fileName,
                filePath: '',
                reason: `Unknown File Type (.${ext})`,
                description: `The file extension ".${ext}" is not recognized as a text or code file. The editor may not display binary content correctly, and opening it could affect performance.`,
                warningType: 'unknown'
            };
        }

        return null;
    }

    /**
     * Show the warning dialog and return user's choice
     */
    show(warningInfo: WarningInfo): Promise<'open' | 'cancel'> {
        return new Promise((resolve) => {
            this.resolvePromise = resolve;

            // Ensure container exists
            if (!this.container) {
                this.createContainer();
            }

            // Update content
            const filenameEl = this.container!.querySelector('.ufw-filename');
            const reasonEl = this.container!.querySelector('.ufw-reason');
            const descEl = this.container!.querySelector('.ufw-description');
            const iconEl = this.container!.querySelector('.ufw-warning-icon');

            if (filenameEl) filenameEl.textContent = warningInfo.fileName;
            if (reasonEl) reasonEl.textContent = warningInfo.reason;
            if (descEl) descEl.textContent = warningInfo.description;

            // Update icon based on warning type
            if (iconEl) {
                switch (warningInfo.warningType) {
                    case 'binary':
                        iconEl.textContent = 'memory';
                        break;
                    case 'large':
                        iconEl.textContent = 'file_present';
                        break;
                    case 'system':
                        iconEl.textContent = 'settings';
                        break;
                    default:
                        iconEl.textContent = 'warning';
                }
            }

            // Show dialog
            this.container!.classList.remove('hidden');

            // Focus cancel button for keyboard accessibility
            const cancelBtn = this.container!.querySelector('.ufw-btn-cancel') as HTMLButtonElement;
            cancelBtn?.focus();

            // Add keyboard handler
            this.boundKeydownHandler = (e: KeyboardEvent) => {
                if (e.key === 'Escape') {
                    this.handleChoice('cancel');
                } else if (e.key === 'Enter') {
                    // If focused on open button, open file
                    const activeEl = document.activeElement;
                    if (activeEl?.classList.contains('ufw-btn-open')) {
                        this.handleChoice('open');
                    } else {
                        this.handleChoice('cancel');
                    }
                }
            };
            document.addEventListener('keydown', this.boundKeydownHandler);
        });
    }

    private handleChoice(choice: 'open' | 'cancel'): void {
        // Hide dialog
        if (this.container) {
            this.container.classList.add('hidden');
        }

        // Remove keyboard handler
        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
            this.boundKeydownHandler = null;
        }

        // Resolve promise
        if (this.resolvePromise) {
            this.resolvePromise(choice);
            this.resolvePromise = null;
        }
    }

    hide(): void {
        if (this.container) {
            this.container.classList.add('hidden');
        }
    }

    dispose(): void {
        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
        }
        if (this.container) {
            this.container.remove();
            this.container = null;
        }
    }
}
