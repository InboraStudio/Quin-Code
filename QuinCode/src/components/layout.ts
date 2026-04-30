
export class LayoutManager {
    private sidebar: HTMLElement | null = null;
    private resizer: HTMLElement | null = null;
    private isResizing: boolean = false;
    private readonly minWidth: number = 150;
    private readonly maxWidth: number = 600;

    constructor() { }

    init(): void {
        this.sidebar = document.getElementById('sidebar');
        this.resizer = document.getElementById('sidebar-resizer');

        if (this.resizer && this.sidebar) {
            this.resizer.addEventListener('mousedown', (e) => this.startResize(e));
        }

        // Initial check
        this.checkWindowSize();

        // Listen for window resize
        window.addEventListener('resize', () => {
            this.checkWindowSize();
        });
    }

    private checkWindowSize(): void {
        if (!this.sidebar) return;

        // Auto-collapse if window is too small
        if (window.innerWidth < 700) {
            if (!this.sidebar.classList.contains('collapsed')) {
                this.sidebar.classList.add('collapsed');
                // Force width to 0 visually
                this.sidebar.style.width = '0px';
            }
        }
    }

    private startResize(e: MouseEvent): void {
        e.preventDefault(); // Prevent text selection initiation
        this.isResizing = true;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        // Add classes for styling
        this.resizer?.classList.add('resizing');
        document.body.classList.add('resizing-sidebar');

        document.addEventListener('mousemove', this.handleResize);
        document.addEventListener('mouseup', this.stopResize);
    }

    private handleResize = (e: MouseEvent): void => {
        if (!this.isResizing || !this.sidebar) return;

        // Calculate width relative to sidebar's left position (handling margins)
        const sidebarRect = this.sidebar.getBoundingClientRect();
        // Since sidebar is on the left, left is usually margin-left
        // We want the width to reach the mouse pointer
        // e.clientX is the mouse X position
        // sidebarRect.left is the sidebar's left edge
        // newWidth = e.clientX - sidebarRect.left

        let newWidth = e.clientX - sidebarRect.left;

        // Snap to collapse
        if (newWidth < 25) {
            newWidth = 0;
            this.sidebar.classList.add('collapsed');
        } else {
            this.sidebar.classList.remove('collapsed');
            if (newWidth < this.minWidth) newWidth = this.minWidth;
            if (newWidth > this.maxWidth) newWidth = this.maxWidth;
        }

        this.sidebar.style.width = `${newWidth}px`;

        // Dispatch resize event
        window.dispatchEvent(new Event('resize'));
    };

    private stopResize = (): void => {
        this.isResizing = false;
        document.body.style.cursor = ''; // Reset to auto
        document.body.style.userSelect = '';

        this.resizer?.classList.remove('resizing');
        document.body.classList.remove('resizing-sidebar');

        document.removeEventListener('mousemove', this.handleResize);
        document.removeEventListener('mouseup', this.stopResize);

        // Final resize trigger
        window.dispatchEvent(new Event('resize'));
    };
}
