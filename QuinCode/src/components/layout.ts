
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
    }

    private startResize(e: MouseEvent): void {
        this.isResizing = true;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none'; // Prevent text selection

        // Add classes for styling if needed
        this.resizer?.classList.add('resizing');

        document.addEventListener('mousemove', this.handleResize);
        document.addEventListener('mouseup', this.stopResize);
    }

    private handleResize = (e: MouseEvent): void => {
        if (!this.isResizing || !this.sidebar) return;

        let newWidth = e.clientX;

        // Constrain width
        if (newWidth < this.minWidth) newWidth = this.minWidth;
        if (newWidth > this.maxWidth) newWidth = this.maxWidth;

        this.sidebar.style.width = `${newWidth}px`;

        // Dispatch resize event so editor can update
        window.dispatchEvent(new Event('resize'));
    };

    private stopResize = (): void => {
        this.isResizing = false;
        document.body.style.cursor = 'default';
        document.body.style.userSelect = '';

        this.resizer?.classList.remove('resizing');

        document.removeEventListener('mousemove', this.handleResize);
        document.removeEventListener('mouseup', this.stopResize);

        // Final resize trigger
        window.dispatchEvent(new Event('resize'));
    };
}
