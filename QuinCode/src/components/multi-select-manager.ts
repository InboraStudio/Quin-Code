// Multi-Tab Selection Manager - Select and drag multiple tabs at once

export class MultiSelectManager {
    private selectedTabs: Set<string> = new Set();
    private selectedElements: Map<string, HTMLElement> = new Map();
    private groupId: string = '';
    private onSelectionChange: ((selected: string[]) => void) | null = null;

    init(groupId: string, onChange?: (selected: string[]) => void): void {
        this.groupId = groupId;
        this.onSelectionChange = onChange || null;
    }

    enableMultiSelect(tabElement: HTMLElement, tabId: string): void {
        // Click handler for selection
        tabElement.addEventListener('click', (e) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                e.stopPropagation();
                this.toggleSelection(tabId, tabElement);
            } else if (!e.shiftKey) {
                // Clear selection if not holding Ctrl/Cmd
                this.clearSelection();
            }
        });

        // Shift-click for range selection
        tabElement.addEventListener('click', (e) => {
            if (e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                this.selectRange(tabId, tabElement);
            }
        });

        // Visual feedback on hover when something is selected
        tabElement.addEventListener('mouseenter', () => {
            if (this.hasSelection() && !this.isSelected(tabId)) {
                tabElement.classList.add('multi-select-hover');
            }
        });

        tabElement.addEventListener('mouseleave', () => {
            tabElement.classList.remove('multi-select-hover');
        });
    }

    toggleSelection(tabId: string, tabElement: HTMLElement): void {
        if (this.selectedTabs.has(tabId)) {
            // Deselect
            this.selectedTabs.delete(tabId);
            this.selectedElements.delete(tabId);
            tabElement.classList.remove('tab-selected');

            // Remove checkmark
            const check = tabElement.querySelector('.selection-check');
            if (check) check.remove();
        } else {
            // Select
            this.selectedTabs.add(tabId);
            this.selectedElements.set(tabId, tabElement);
            tabElement.classList.add('tab-selected');

            // Add checkmark
            const check = document.createElement('div');
            check.className = 'selection-check';
            check.innerHTML = '<span class="material-icons">check_circle</span>';
            tabElement.appendChild(check);
        }

        this.notifyChange();
    }

    selectRange(endTabId: string, endElement: HTMLElement): void {
        // Get all tabs in the container
        const container = endElement.parentElement;
        if (!container) return;

        const allTabs = Array.from(container.querySelectorAll('[data-tab-id]')) as HTMLElement[];

        // Find the last selected tab
        let startIndex = -1;
        if (this.selectedElements.size > 0) {
            const lastSelected = Array.from(this.selectedElements.values()).pop();
            startIndex = allTabs.indexOf(lastSelected!);
        }

        const endIndex = allTabs.findIndex(el => el.dataset.tabId === endTabId);

        if (startIndex === -1) {
            // No previous selection, just select this one
            this.toggleSelection(endTabId, endElement);
            return;
        }

        // Select range
        const [min, max] = startIndex < endIndex ? [startIndex, endIndex] : [endIndex, startIndex];

        for (let i = min; i <= max; i++) {
            const tab = allTabs[i];
            const tabId = tab.dataset.tabId!;
            if (!this.selectedTabs.has(tabId)) {
                this.toggleSelection(tabId, tab);
            }
        }
    }

    selectAll(tabs: Array<{ id: string, element: HTMLElement }>): void {
        tabs.forEach(tab => {
            if (!this.selectedTabs.has(tab.id)) {
                this.toggleSelection(tab.id, tab.element);
            }
        });
    }

    clearSelection(): void {
        this.selectedTabs.forEach(tabId => {
            const element = this.selectedElements.get(tabId);
            if (element) {
                element.classList.remove('tab-selected');
                const check = element.querySelector('.selection-check');
                if (check) check.remove();
            }
        });

        this.selectedTabs.clear();
        this.selectedElements.clear();
        this.notifyChange();
    }

    getSelected(): string[] {
        return Array.from(this.selectedTabs);
    }

    getSelectedElements(): HTMLElement[] {
        return Array.from(this.selectedElements.values());
    }

    isSelected(tabId: string): boolean {
        return this.selectedTabs.has(tabId);
    }

    hasSelection(): boolean {
        return this.selectedTabs.size > 0;
    }

    getSelectionCount(): number {
        return this.selectedTabs.size;
    }

    private notifyChange(): void {
        if (this.onSelectionChange) {
            this.onSelectionChange(this.getSelected());
        }

        // Update visual indicator
        this.updateSelectionBadge();
    }

    private updateSelectionBadge(): void {
        // Remove existing badge
        const existing = document.querySelector('.multi-select-badge');
        if (existing) existing.remove();

        if (this.selectedTabs.size === 0) return;

        // Create badge
        const badge = document.createElement('div');
        badge.className = 'multi-select-badge';
        badge.textContent = `${this.selectedTabs.size} selected`;
        badge.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            background: var(--accent-primary);
            color: white;
            padding: 8px 16px;
            border-radius: 20px;
            font-size: 12px;
            font-weight: 600;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            z-index: 10001;
            animation: badge-appear 0.2s ease-out;
            cursor: pointer;
        `;

        // Click to clear
        badge.addEventListener('click', () => {
            this.clearSelection();
        });

        // Add tooltip
        badge.title = 'Click to clear selection';

        document.body.appendChild(badge);
    }

    dispose(): void {
        this.clearSelection();
        const badge = document.querySelector('.multi-select-badge');
        if (badge) badge.remove();
    }
}
