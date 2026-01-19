
// Tab Manager - Coordinator for Editor Groups (Split View Support)

import { EditorManager } from './editor';
import { SettingsManager } from '../core/settings';
import { ImagePreview } from './image-preview';
import { BinaryViewer } from './binary-viewer';
import { ModelViewer } from './model-viewer';
import { AudioViewer } from './audio-viewer';
import { MarkdownPreview } from './markdown-preview';
import { EditorGroup, Tab } from './editor-group';
import { SplitViewManager } from './split-view-manager';
import { StatusBar } from './status-bar';

export class TabManager {
    private splitViewManager: SplitViewManager;

    // Dependencies
    private mainEditorManager: EditorManager;
    private settingsManager: SettingsManager;
    private statusBar: StatusBar;
    private imagePreview: ImagePreview;
    private binaryViewer: BinaryViewer;
    private modelViewer: ModelViewer;
    private audioViewer: AudioViewer;
    private markdownPreview: MarkdownPreview;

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
        this.statusBar = (editorManager as any).statusBar;
        this.imagePreview = imagePreview;
        this.binaryViewer = binaryViewer;
        this.modelViewer = modelViewer;
        this.audioViewer = audioViewer;
        this.markdownPreview = markdownPreview;

        // Create split view manager (will be initialized in init())
        const editorArea = document.getElementById('editor-area');
        if (!editorArea) {
            throw new Error('Editor area not found');
        }

        this.splitViewManager = new SplitViewManager(
            editorArea,
            settingsManager,
            this.statusBar,
            imagePreview,
            binaryViewer,
            modelViewer,
            audioViewer,
            markdownPreview
        );
    }

    async init(): Promise<void> {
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

        // Initialize split view manager with existing editor
        await this.splitViewManager.init(
            existingTabsContainer,
            existingEditorContainer,
            this.mainEditorManager
        );
    }

    // ===== Public API (Delegating to Active Group) =====

    createNewTab(): void {
        this.splitViewManager.getActiveGroup()?.createNewTab();
    }

    openFile(filePath: string, content: string): void {
        this.splitViewManager.getActiveGroup()?.openFile(filePath, content);
    }

    openImageFile(filePath: string, imageData: string, imageSize: number): void {
        this.splitViewManager.getActiveGroup()?.openImageFile(filePath, imageData, imageSize);
    }

    openPdfFile(filePath: string, pdfData: ArrayBuffer, pdfSize: number): void {
        this.splitViewManager.getActiveGroup()?.openPdfFile(filePath, pdfData, pdfSize);
    }

    openBinaryFile(filePath: string, binaryData: ArrayBuffer, binarySize: number): void {
        this.splitViewManager.getActiveGroup()?.openBinaryFile(filePath, binaryData, binarySize);
    }

    openModelFile(filePath: string, modelData: ArrayBuffer, modelSize: number): void {
        this.splitViewManager.getActiveGroup()?.openModelFile(filePath, modelData, modelSize);
    }

    openAudioFile(filePath: string, audioData: ArrayBuffer, audioSize: number): void {
        this.splitViewManager.getActiveGroup()?.openAudioFile(filePath, audioData, audioSize);
    }

    openMarkdownFile(filePath: string, content: string): void {
        this.splitViewManager.getActiveGroup()?.openMarkdownFile(filePath, content);
    }

    saveCurrentTab(): Promise<void> {
        return (this.splitViewManager.getActiveGroup() as any)?.saveCurrentTab?.() || Promise.resolve();
    }

    saveCurrentTabAs(): Promise<void> {
        return (this.splitViewManager.getActiveGroup() as any)?.saveCurrentTabAs?.() || Promise.resolve();
    }

    closeCurrentTab(): void {
        const tab = this.splitViewManager.getActiveGroup()?.getActiveTab();
        if (tab) {
            this.splitViewManager.getActiveGroup()?.closeTab(tab.id);
        }
    }

    closeTab(tabId: string): void {
        this.splitViewManager.getAllGroups().forEach(g => g.closeTab(tabId));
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

    // ===== Split View Logic (delegated to SplitViewManager) =====

    splitRight(): void {
        const activePanel = this.splitViewManager.getActivePanel();
        if (activePanel) {
            // This will be handled by the split toolbar buttons
            console.log('Use the split buttons in the editor toolbar');
        }
    }

    // Helper to cleanup
    dispose(): void {
        this.splitViewManager.dispose();
    }

    getTabs(): Tab[] {
        const activeGroup = this.splitViewManager.getActiveGroup();
        return activeGroup ? (activeGroup as any).tabs : [];
    }

    getActiveTab(): Tab | null {
        return this.splitViewManager.getActiveGroup()?.getActiveTab() || null;
    }
}
