// Custom Menu Bar Manager - VS Code Style Menus

export class MenuBarManager {
    private menubarItems: NodeListOf<Element> | null = null;
    private dropdownsContainer: HTMLElement | null = null;
    private activeMenu: string | null = null;

    init(): void {
        this.menubarItems = document.querySelectorAll('.menubar-item');
        this.dropdownsContainer = document.getElementById('menubar-dropdowns');

        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        // Menu bar item clicks
        this.menubarItems?.forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const menu = item.getAttribute('data-menu');
                if (menu) {
                    this.toggleMenu(menu);
                }
            });
        });

        // Menu item actions
        const menuItems = document.querySelectorAll('.menu-item[data-action]');
        menuItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = item.getAttribute('data-action');
                if (action) {
                    this.handleMenuAction(action);
                    this.closeMenus();
                }
            });
        });

        // Click outside to close
        document.addEventListener('click', () => {
            this.closeMenus();
        });

        // Prevent dropdown clicks from closing
        this.dropdownsContainer?.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    }

    private toggleMenu(menuName: string): void {
        if (this.activeMenu === menuName) {
            this.closeMenus();
            return;
        }

        this.closeMenus();
        this.activeMenu = menuName;

        // Show dropdown
        this.dropdownsContainer?.classList.remove('hidden');
        const dropdown = document.querySelector(`[data-menu-dropdown="${menuName}"]`);
        dropdown?.classList.add('active');

        // Highlight menubar item
        const menubarItem = document.querySelector(`[data-menu="${menuName}"]`);
        menubarItem?.classList.add('active');

        // Position dropdown below the menubar item
        if (dropdown && menubarItem) {
            const rect = menubarItem.getBoundingClientRect();
            (dropdown as HTMLElement).style.left = `${rect.left}px`;
        }
    }

    private closeMenus(): void {
        this.activeMenu = null;
        this.dropdownsContainer?.classList.add('hidden');

        // Remove all active states
        document.querySelectorAll('.menubar-item.active').forEach(item => {
            item.classList.remove('active');
        });
        document.querySelectorAll('.menu-dropdown.active').forEach(dropdown => {
            dropdown.classList.remove('active');
        });
    }

    private handleMenuAction(action: string): void {
        switch (action) {
            case 'new-file':
                document.getElementById('btn-new')?.click();
                break;
            case 'open-file':
                document.getElementById('btn-open')?.click();
                break;
            case 'open-folder':
                document.getElementById('btn-open-folder')?.click();
                break;
            case 'save':
                document.getElementById('btn-save')?.click();
                break;
            case 'save-as':
                this.triggerSaveAs();
                break;
            case 'undo':
                document.execCommand('undo');
                break;
            case 'redo':
                document.execCommand('redo');
                break;
            case 'cut':
                document.execCommand('cut');
                break;
            case 'copy':
                document.execCommand('copy');
                break;
            case 'paste':
                document.execCommand('paste');
                break;
            case 'find':
                document.getElementById('btn-find')?.click();
                break;
            case 'replace':
                document.getElementById('btn-replace')?.click();
                break;
            case 'toggle-sidebar':
                this.toggleSidebar();
                break;
            case 'toggle-terminal':
                // Terminal manager is initialized in main.ts
                // Trigger custom event to toggle terminal
                window.dispatchEvent(new CustomEvent('toggle-terminal'));
                break;
            case 'toggle-theme':
                document.getElementById('btn-theme')?.click();
                break;
            case 'settings':
                document.getElementById('btn-settings')?.click();
                break;
            case 'keyboard-shortcuts':
                // Dispatch event to show shortcuts panel
                window.dispatchEvent(new CustomEvent('show-shortcuts-panel'));
                break;
            case 'toggle-deepview':
                // Dispatch event to toggle Deep View
                window.dispatchEvent(new CustomEvent('toggle-deepview'));
                break;
            case 'support':
                // Open GitHub support link
                (window as any).electronAPI.openExternal('https://github.com/inborastudio');
                break;
            case 'about':
                this.showAbout();
                break;
        }
    }

    private triggerSaveAs(): void {
        // Trigger save-as event
        const event = new KeyboardEvent('keydown', {
            key: 's',
            ctrlKey: true,
            shiftKey: true
        });
        document.dispatchEvent(event);
    }

    private toggleSidebar(): void {
        const sidebar = document.getElementById('sidebar');
        sidebar?.classList.toggle('collapsed');
    }

    private showAbout(): void {
        alert('QuinCode Editor\nVersion 1.2.4\nby Inbora Studio\n\nA lightweight, and small code editor.');
    }
}
