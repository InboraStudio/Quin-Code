// Professional Scrolling Enhancement for Split Views

export class SplitViewScrollManager {
    private container: HTMLElement | null = null;
    private scrollTimeout: NodeJS.Timeout | null = null;
    private isScrolling = false;

    init(containerSelector: string = '#split-view-container'): void {
        this.container = document.querySelector(containerSelector);
        if (!this.container) return;

        // Add scroll event listener
        this.container.addEventListener('scroll', this.handleScroll.bind(this));

        // Add Ctrl+Scroll for horizontal navigation
        this.container.addEventListener('wheel', this.handleWheelScroll.bind(this), { passive: false });

        // Add keyboard scroll support
        this.container.setAttribute('tabindex', '0');
        this.container.addEventListener('keydown', this.handleKeyboardScroll.bind(this));

        // Initialize scroll shadows
        this.updateScrollShadows();

        // Add footer hover scroll support
        this.setupFooterScrolling();
    }

    private setupFooterScrolling(): void {
        // Find the status bar (footer)
        const statusBar = document.querySelector('#status-bar');
        if (!statusBar) return;

        // Add hover scroll to footer
        statusBar.addEventListener('wheel', (e: Event) => {
            const wheelEvent = e as WheelEvent;
            if (!this.container) return;

            // Scroll split view horizontally when scrolling on footer
            wheelEvent.preventDefault();

            // Use the scroll delta to move horizontally
            const scrollAmount = wheelEvent.deltaY * 1.5; // 1.5x multiplier for smooth feel
            this.container.scrollLeft += scrollAmount;
        }, { passive: false });
    }

    private handleWheelScroll(e: WheelEvent): void {
        if (!this.container) return;

        // Ctrl+Shift+Scroll for smooth horizontal scrolling
        if (e.ctrlKey && e.shiftKey) {
            e.preventDefault();

            // Scroll horizontally based on wheel delta
            const scrollAmount = e.deltaY * 2; // Multiply for smoother feel
            this.container.scrollLeft += scrollAmount;

            return;
        }

        // Regular scroll (convert vertical to horizontal)
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            this.container.scrollLeft += e.deltaY;
        }
    }

    private handleScroll(): void {
        if (!this.container) return;

        // Add scrolling class
        if (!this.isScrolling) {
            this.container.classList.add('scrolling');
            this.isScrolling = true;
        }

        // Clear existing timeout
        if (this.scrollTimeout) {
            clearTimeout(this.scrollTimeout);
        }

        // Remove scrolling class after scroll ends
        this.scrollTimeout = setTimeout(() => {
            this.container?.classList.remove('scrolling');
            this.isScrolling = false;
        }, 150);

        // Update scroll shadows
        this.updateScrollShadows();
    }

    private handleKeyboardScroll(e: KeyboardEvent): void {
        if (!this.container) return;

        const scrollAmount = 100;
        let handled = false;

        switch (e.key) {
            case 'ArrowRight':
                this.container.scrollLeft += scrollAmount;
                handled = true;
                break;
            case 'ArrowLeft':
                this.container.scrollLeft -= scrollAmount;
                handled = true;
                break;
            case 'ArrowDown':
                this.container.scrollTop += scrollAmount;
                handled = true;
                break;
            case 'ArrowUp':
                this.container.scrollTop -= scrollAmount;
                handled = true;
                break;
            case 'Home':
                if (e.ctrlKey) {
                    this.container.scrollTop = 0;
                    this.container.scrollLeft = 0;
                    handled = true;
                }
                break;
            case 'End':
                if (e.ctrlKey) {
                    this.container.scrollTop = this.container.scrollHeight;
                    this.container.scrollLeft = this.container.scrollWidth;
                    handled = true;
                }
                break;
            case 'PageDown':
                this.container.scrollTop += this.container.clientHeight;
                handled = true;
                break;
            case 'PageUp':
                this.container.scrollTop -= this.container.clientHeight;
                handled = true;
                break;
        }

        if (handled) {
            e.preventDefault();
        }
    }

    private updateScrollShadows(): void {
        if (!this.container) return;

        const { scrollTop, scrollLeft, scrollHeight, scrollWidth, clientHeight, clientWidth } = this.container;

        // Update data attributes for CSS to use
        const hasHorizontalScroll = scrollWidth > clientWidth;
        const hasVerticalScroll = scrollHeight > clientHeight;
        const isScrolledRight = scrollLeft > 0;
        const isScrolledDown = scrollTop > 0;
        const isScrolledToBottom = scrollTop + clientHeight >= scrollHeight - 5;
        const isScrolledToRight = scrollLeft + clientWidth >= scrollWidth - 5;

        this.container.setAttribute('data-has-h-scroll', hasHorizontalScroll.toString());
        this.container.setAttribute('data-has-v-scroll', hasVerticalScroll.toString());
        this.container.setAttribute('data-scrolled-right', isScrolledRight.toString());
        this.container.setAttribute('data-scrolled-down', isScrolledDown.toString());
        this.container.setAttribute('data-at-bottom', isScrolledToBottom.toString());
        this.container.setAttribute('data-at-right', isScrolledToRight.toString());
    }

    // Public methods for programmatic scrolling
    scrollToPanel(panelId: string): void {
        if (!this.container) return;

        const panel = document.querySelector(`[data-panel-id="${panelId}"]`);
        if (panel) {
            panel.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
    }

    scrollToStart(): void {
        if (!this.container) return;
        this.container.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }

    scrollToEnd(): void {
        if (!this.container) return;
        this.container.scrollTo({
            top: this.container.scrollHeight,
            left: this.container.scrollWidth,
            behavior: 'smooth'
        });
    }

    dispose(): void {
        if (this.scrollTimeout) {
            clearTimeout(this.scrollTimeout);
        }
    }
}

// Initialize scroll manager globally
export function initializeSplitViewScrolling(): SplitViewScrollManager {
    const scrollManager = new SplitViewScrollManager();
    scrollManager.init();
    return scrollManager;
}
