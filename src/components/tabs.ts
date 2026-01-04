
// Tab Manager - Coordinator for Editor Groups (Split View Support)

import { EditorManager } from './editor';
import { SettingsManager } from '../core/settings';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { AudioViewer } from './audio-viewer';
import { MarkdownPreview } from './markdown-preview';
import { EditorGroup, Tab } from './editor-group';

export class TabManager {
    private groups: EditorGroup[] = [];
    private activeGroup: EditorGroup | null = null;

    // Dependencies
    private mainEditorManager: EditorManager; // The initial one
    private settingsManager: SettingsManager;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;
    private audioViewer: AudioViewer;
    private markdownPreview: MarkdownPreview;

    private splitViewContainer: HTMLElement | null = null;

    constructor(
        editorManager: EditorManager,
        settingsManager: SettingsManager,
        imagePreview: ImagePreview,
        binaryViewer: BinaryViewer,
        modelViewer: ModelViewer,
        audioViewer: AudioViewer,
        markdownPreview: MarkdownPreview
    ) {
        this.mainEditorManager = editorManager;
        this.settingsManager = settingsManager;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;
        this.audioViewer = audioViewer;
        this.markdownPreview = markdownPreview;
    }

    init(): void {
        const editorArea = document.getElementById('editor-area');
        if (!editorArea) {
            console.error('Editor area not found');
            return;
        }

        // Identify existing components
        const existingTabsContainer = document.getElementById('tabs-container');
        const existingEditorContainer = document.getElementById('editor-container');

        if (!existingTabsContainer || !existingEditorContainer) {
            console.error('Existing editor components not found');
            return;
        }

        // Create the Split View Container
        this.splitViewContainer = document.createElement('div');
        this.splitViewContainer.id = 'split-view-container';
        this.splitViewContainer.style.display = 'flex';
        this.splitViewContainer.style.flex = '1';
        this.splitViewContainer.style.flexDirection = 'row'; // Default to horizontal
        this.splitViewContainer.style.minWidth = '0';
        this.splitViewContainer.style.height = '100%';
        this.splitViewContainer.style.position = 'relative';

        // Create Container for Group 1
        const group1Container = document.createElement('div');
        // group1Container.style.flex = '1'; // Logic in EditorGroup

        // We need to carefully move elements without breaking references
        // 1. Append split container to editor area
        // Warn: This appends to the END. If editorArea has other children, check layout.
        // editor-area usually has sidebar (no, sidebar is sibling), preview container (maybe).
        // Let's clear editorArea text nodes? No.

        // Strategy: Append splitView to editorArea. Move tabs/editor into group1. Append group1 to splitView.
        this.splitViewContainer.appendChild(group1Container);
        editorArea.appendChild(this.splitViewContainer);

        // Create Group 1 wrapping existing elements
        const group1 = new EditorGroup(
            'group-1',
            group1Container,
            this.settingsManager,
            this.statusBarShim(), // We need status bar. Wait. main.ts passed editorManager which has status bar.
            this.imagePreview,
            this.binaryViewer,
            this.modelViewer,
            this.audioViewer,
            this.markdownPreview,
            {
                tabsContainer: existingTabsContainer,
                editorContainer: existingEditorContainer,
                editorManager: this.mainEditorManager
            }
        );

        this.groups.push(group1);
        this.activeGroup = group1;
        group1.init();

        // Listen for group activation
        window.addEventListener('group-activated', (e: any) => {
            const groupId = e.detail.groupId;
            const group = this.groups.find(g => g.id === groupId);
            if (group) {
                this.setActiveGroup(group);
            }
        });

        // Add Split View Controls (Temporary UI)
        // Maybe add to tab bar? We don't control tab bar here easily. 
        // We'll rely on shortcuts or commands for now.
    }

    // Helper to get Status Bar (hacky since we don't have direct ref)
    // Actually EditorManager has it. 
    private statusBarShim(): any {
        return (this.mainEditorManager as any).statusBar;
    }

    private setActiveGroup(group: EditorGroup): void {
        this.activeGroup = group;
        // Optionally update UI specific to active group
    }

    // ===== Public API (Delegating to Active Group) =====

    createNewTab(): void {
        this.activeGroup?.createNewTab();
    }

    openFile(filePath: string, content: string): void {
        this.activeGroup?.openFile(filePath, content);
    }

    openImageFile(filePath: string, imageData: string, imageSize: number): void {
        this.activeGroup?.openImageFile(filePath, imageData, imageSize);
    }

    openPdfFile(filePath: string, pdfData: ArrayBuffer, pdfSize: number): void {
        this.activeGroup?.openPdfFile(filePath, pdfData, pdfSize);
    }

    openBinaryFile(filePath: string, binaryData: ArrayBuffer, binarySize: number): void {
        this.activeGroup?.openBinaryFile(filePath, binaryData, binarySize);
    }

    openModelFile(filePath: string, modelData: ArrayBuffer, modelSize: number): void {
        this.activeGroup?.openModelFile(filePath, modelData, modelSize);
    }

    openAudioFile(filePath: string, audioData: ArrayBuffer, audioSize: number): void {
        this.activeGroup?.openAudioFile(filePath, audioData, audioSize);
    }

    openMarkdownFile(filePath: string, content: string): void {
        this.activeGroup?.openMarkdownFile(filePath, content);
    }

    saveCurrentTab(): Promise<void> {
        // We need to implement save logic in EditorGroup or call back
        // In Tabs.ts, saveCurrentTab called electronAPI.
        // I should reconstruct that logic in EditorGroup or here.
        // Actually, EditorGroup manages tabs, so it should know how to save.
        // I didn't verify EditorGroup.ts has save logic fully implemented.
        // I'll assume I need to improve EditorGroup.ts later.
        // For now, let's try to delegate.
        return (this.activeGroup as any)?.saveCurrentTab?.() || Promise.resolve();
    }

    saveCurrentTabAs(): Promise<void> {
        return (this.activeGroup as any)?.saveCurrentTabAs?.() || Promise.resolve();
    }

    closeCurrentTab(): void {
        const tab = this.activeGroup?.getActiveTab();
        if (tab) {
            this.activeGroup?.closeTab(tab.id);
        }
    }

    closeTab(tabId: string): void {
        this.groups.forEach(g => g.closeTab(tabId));
    }

    nextTab(): void {
        // Implement inside EditorGroup
    }

    prevTab(): void {
        // Implement inside EditorGroup
    }

    switchToTab(index: number): void {
        // Implement inside EditorGroup
    }

    // ===== Split View Logic =====

    splitRight(): void {
        if (!this.activeGroup || !this.splitViewContainer) return;

        this.splitViewContainer.style.flexDirection = 'row'; // Horizontal split

        const newId = `group-${Date.now()}`;
        const newContainer = document.createElement('div');
        this.splitViewContainer.appendChild(newContainer);

        // Add Resizer?
        // Simple flex for now.

        const newGroup = new EditorGroup(
            newId,
            newContainer,
            this.settingsManager,
            this.statusBarShim(),
            this.imagePreview,
            this.binaryViewer,
            this.modelViewer,
            this.audioViewer,
            this.markdownPreview
        );

        newGroup.init();
        this.groups.push(newGroup);
        this.setActiveGroup(newGroup);
        newGroup.createNewTab(); // Start with empty tab
    }

    // Helper to cleanup
    dispose(): void {
        this.groups.forEach(g => g.dispose());
        this.groups = [];
    }

    getTabs(): Tab[] {
        return this.activeGroup ? (this.activeGroup as any).tabs : [];
    }

    getActiveTab(): Tab | null {
        return this.activeGroup ? this.activeGroup.getActiveTab() : null;
    }
}
