import { TabDragDropManager } from './tab-drag-drop';
import { SplitViewManager } from './split-view-manager';

// Make drag-drop manager globally accessible for EditorGroup
declare global {
    interface Window {
        splitViewDragDropManager?: TabDragDropManager;
    }
}

/**
 * Call this function in EditorGroup.renderTabs() to enable dragging on each tab
 *
 * Usage in editor-group.ts renderTabs() method:
 *
 * ```typescript
 * // After creating each tabEl element
 * if (window.splitViewDragDropManager) {
 *     window.splitViewDragDropManager.enableTabDragging(
 *         tabEl,
 *         tab.id,
 *         this.id  // group ID
 *     );
 * }
 * ```
 */

// Initialize in split-view-manager.ts constructor:
// window.splitViewDragDropManager = this.dragDropManager;
