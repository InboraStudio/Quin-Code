// Deep View Algorithm Visualizer - Main Class
import * as PIXI from 'pixi.js';
import { JavaScriptParser } from './visualizer/parsers/javascript-parser';
import { VariableGridVisualizer } from './visualizer/visualizers/variable-grid';
import { DataStructureVisualizer } from './visualizer/visualizers/data-structure';
import {
    ExecutionState,
    VisualizationConfig,
    VisualizerMode,
    DataStructureNode
} from './visualizer/types';

export class AlgorithmVisualizer {
    private container: HTMLElement | null = null;
    private pixiApp: PIXI.Application | null = null;
    private parser: JavaScriptParser;
    private executionTrace: ExecutionState[] = [];
    private currentStep: number = 0;
    private mode: VisualizerMode = 'idle';

    // Visualizers
    private variableGrid: VariableGridVisualizer | null = null;
    private dataStructureViz: DataStructureVisualizer | null = null;

    // UI Elements
    private controlPanel: HTMLElement | null = null;
    private canvas: HTMLCanvasElement | null = null;
    private playButton: HTMLButtonElement | null = null;
    private pauseButton: HTMLButtonElement | null = null;
    private stepButton: HTMLButtonElement | null = null;
    private resetButton: HTMLButtonElement | null = null;
    private speedSlider: HTMLInputElement | null = null;
    private stepDisplay: HTMLElement | null = null;

    // Animation
    private animationFrameId: number | null = null;
    private playbackSpeed: number = 500; // ms per step

    // Configuration
    private config: VisualizationConfig = {
        speed: 50,
        theme: 'dark',
        showMemory: true,
        showCallStack: true,
        showTimeline: true,
        autoPlay: false,
        maxSteps: 10000
    };

    constructor() {
        this.parser = new JavaScriptParser();
    }

    /**
     * Initialize the visualizer
     */
    async init(): Promise<void> {
        this.container = document.getElementById('deepview-container'); 
        if (!this.container) { 
            console.error('DeepView container not found');
            return;
        }

        // Find canvas
        this.canvas = this.container.querySelector('#deepview-canvas') as HTMLCanvasElement;
        if (!this.canvas) {
            console.error('DeepView canvas not found');
            return;
        }

        // Initialize Pixi.js
        await this.initPixi();

        // Initialize visualizers
        if (this.pixiApp) {
            this.variableGrid = new VariableGridVisualizer(this.pixiApp.stage);
            this.dataStructureViz = new DataStructureVisualizer(this.pixiApp.stage);

            // Position visualizers
            this.variableGrid.setPosition(20, 20);
            this.dataStructureViz.setPosition(360, 20);
        }

        // Setup controls
        this.setupControls();

        // Apply theme
        this.applyTheme();

        console.log('✅ DeepView Algorithm Visualizer initialized');
    }

    /**
     * Initialize Pixi.js application
     */
    private async initPixi(): Promise<void> {
        if (!this.canvas) return;

        this.pixiApp = new PIXI.Application();
        await this.pixiApp.init({
            canvas: this.canvas,
            width: this.canvas.clientWidth,
            height: this.canvas.clientHeight,
            backgroundColor: 0x1e1e1e,
            antialias: true,
            resolution: window.devicePixelRatio || 1,
            autoDensity: true
        });

        // Handle resize
        window.addEventListener('resize', () => this.handleResize());
    }

    /**
     * Setup control panel
     */
    private setupControls(): void {
        this.playButton = document.getElementById('deepview-play') as HTMLButtonElement;
        this.pauseButton = document.getElementById('deepview-pause') as HTMLButtonElement;
        this.stepButton = document.getElementById('deepview-step') as HTMLButtonElement;
        this.resetButton = document.getElementById('deepview-reset') as HTMLButtonElement;
        this.speedSlider = document.getElementById('deepview-speed') as HTMLInputElement;
        this.stepDisplay = document.getElementById('deepview-step-display');

        this.playButton?.addEventListener('click', () => this.play());
        this.pauseButton?.addEventListener('click', () => this.pause());
        this.stepButton?.addEventListener('click', () => this.step());
        this.resetButton?.addEventListener('click', () => this.reset());
        this.speedSlider?.addEventListener('input', (e) => {
            const value = parseInt((e.target as HTMLInputElement).value);
            this.setSpeed(value);
        });

        // Close button
        document.getElementById('deepview-close')?.addEventListener('click', () => this.hide());
    }

    /**
     * Load and visualize code
     */
    async loadCode(code: string, language: string = 'javascript'): Promise<void> {
        if (language !== 'javascript' && language !== 'typescript') {
            console.error('Only JavaScript/TypeScript supported currently');
            return;
        }

        // Parse and execute code
        this.executionTrace = await this.parser.execute(code);
        this.currentStep = 0;
        this.mode = 'idle';

        if (this.executionTrace.length > 0) {
            this.renderStep(0);
            this.updateStepDisplay();
        }

        console.log(`📊 Loaded ${this.executionTrace.length} execution steps`);
    }

    /**
     * Render a specific execution step
     */
    private renderStep(step: number): void {
        if (step < 0 || step >= this.executionTrace.length) return;

        const state = this.executionTrace[step];

        // Render variables
        if (this.variableGrid) {
            const changedVars = this.getChangedVariables(step);
            this.variableGrid.render(state.variables, changedVars);
        }

        // Detect and render data structures
        const dataStructures = this.detectDataStructures(state);
        if (this.dataStructureViz && dataStructures.length > 0) {
            this.dataStructureViz.visualize(dataStructures[0]);
        }

        // Highlight current line in Monaco (would be integrated with EditorManager)
        this.highlightLine(state.line);
    }

    /**
     * Get variables that changed from previous step
     */
    private getChangedVariables(step: number): Set<string> {
        const changed = new Set<string>();
        if (step === 0) return changed;

        const current = this.executionTrace[step];
        const previous = this.executionTrace[step - 1];

        current.variables.forEach((varInfo, name) => {
            const prevVar = previous.variables.get(name);
            if (!prevVar || prevVar.value !== varInfo.value) {
                changed.add(name);
            }
        });

        return changed;
    }

    /**
     * Detect data structures in current state
     */
    private detectDataStructures(state: ExecutionState): DataStructureNode[] {
        const structures: DataStructureNode[] = [];

        state.variables.forEach(varInfo => {
            if (varInfo.type === 'array') {
                structures.push({
                    id: varInfo.name,
                    value: varInfo.value,
                    type: 'array'
                });
            } else if (varInfo.type === 'object') {
                // Check if it's a tree node or linked list node
                const obj = varInfo.value as any;
                if (obj && (obj.left !== undefined || obj.right !== undefined)) {
                    structures.push(this.convertToTreeNode(obj, varInfo.name));
                } else if (obj && obj.next !== undefined) {
                    structures.push(this.convertToLinkedListNode(obj, varInfo.name));
                }
            }
        });

        return structures;
    }

    /**
     * Convert object to tree node
     */
    private convertToTreeNode(obj: any, name: string): DataStructureNode {
        return {
            id: name,
            value: obj.val !== undefined ? obj.val : obj.value,
            type: 'tree',
            left: obj.left ? this.convertToTreeNode(obj.left, `${name}.left`) : undefined,
            right: obj.right ? this.convertToTreeNode(obj.right, `${name}.right`) : undefined
        };
    }

    /**
     * Convert object to linked list node
     */
    private convertToLinkedListNode(obj: any, name: string): DataStructureNode {
        return {
            id: name,
            value: obj.val !== undefined ? obj.val : obj.value,
            type: 'linkedlist',
            next: obj.next ? this.convertToLinkedListNode(obj.next, `${name}.next`) : undefined
        };
    }

    /**
     * Play animation
     */
    play(): void {
        if (this.mode === 'running') return;
        this.mode = 'running';
        this.playButton?.classList.add('hidden');
        this.pauseButton?.classList.remove('hidden');
        this.animate();
    }

    /**
     * Pause animation
     */
    pause(): void {
        this.mode = 'paused';
        this.playButton?.classList.remove('hidden');
        this.pauseButton?.classList.add('hidden');
        if (this.animationFrameId) {
            clearTimeout(this.animationFrameId);
            this.animationFrameId = null;
        }
    }

    /**
     * Step forward
     */
    step(): void {
        if (this.currentStep < this.executionTrace.length - 1) {
            this.currentStep++;
            this.renderStep(this.currentStep);
            this.updateStepDisplay();
        }
    }

    /**
     * Reset to beginning
     */
    reset(): void {
        this.pause();
        this.currentStep = 0;
        if (this.executionTrace.length > 0) {
            this.renderStep(0);
            this.updateStepDisplay();
        }
    }

    /**
     * Animation loop
     */
    private animate(): void {
        if (this.mode !== 'running') return;

        if (this.currentStep < this.executionTrace.length - 1) {
            this.currentStep++;
            this.renderStep(this.currentStep);
            this.updateStepDisplay();
            this.animationFrameId = window.setTimeout(() => this.animate(), this.playbackSpeed);
        } else {
            this.mode = 'finished';
            this.playButton?.classList.remove('hidden');
            this.pauseButton?.classList.add('hidden');
        }
    }

    /**
     * Set playback speed
     */
    setSpeed(value: number): void {
        this.config.speed = value;
        // Map 0-100 to 1000ms-100ms
        this.playbackSpeed = 1000 - (value * 9);
    }

    /**
     * Update step display
     */
    private updateStepDisplay(): void {
        if (this.stepDisplay) {
            this.stepDisplay.textContent = `Step ${this.currentStep + 1} / ${this.executionTrace.length}`;
        }
    }

    /**
     * Highlight line in code editor
     */
    private highlightLine(line: number): void {
        // This would integrate with EditorManager to highlight the current line
        // For now, just dispatch an event
        window.dispatchEvent(new CustomEvent('deepview-highlight-line', {
            detail: { line }
        }));
    }

    /**
     * Apply IDE theme to visualizer
     */
    applyTheme(): void {
        const root = document.documentElement;
        const computedStyle = getComputedStyle(root);

        const theme = {
            'bg-primary': computedStyle.getPropertyValue('--bg-primary').trim(),
            'bg-secondary': computedStyle.getPropertyValue('--bg-secondary').trim(),
            'text-primary': computedStyle.getPropertyValue('--text-primary').trim(),
            'border-color': computedStyle.getPropertyValue('--border-color').trim(),
            'accent-primary': computedStyle.getPropertyValue('--accent-primary').trim(),
            'accent-secondary': computedStyle.getPropertyValue('--accent-secondary').trim(),
            'success': computedStyle.getPropertyValue('--success').trim(),
            'warning': computedStyle.getPropertyValue('--warning').trim(),
            'info': computedStyle.getPropertyValue('--info').trim(),
            'text-muted': computedStyle.getPropertyValue('--text-muted').trim()
        };

        // Update Pixi background
        const bgColor = theme['bg-primary'] || '#1e1e1e';
        if (this.pixiApp) {
            this.pixiApp.renderer.background.color = parseInt(bgColor.replace('#', '0x'));
        }

        // Update visualizer themes
        this.variableGrid?.updateTheme(theme);
        this.dataStructureViz?.updateTheme(theme);
    }

    /**
     * Handle window resize
     */
    private handleResize(): void {
        if (!this.canvas || !this.pixiApp) return;

        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;

        this.pixiApp.renderer.resize(width, height);
    }

    /**
     * Show visualizer panel
     */
    show(): void {
        this.container?.classList.remove('hidden');
        this.handleResize();
    }

    /**
     * Hide visualizer panel
     */
    hide(): void {
        this.pause();
        this.container?.classList.add('hidden');
    }

    /**
     * Toggle visualizer panel
     */
    toggle(): void {
        if (this.container?.classList.contains('hidden')) {
            this.show();
        } else {
            this.hide();
        }
    }

    /**
     * Cleanup
     */
    destroy(): void {
        this.pause();
        if (this.pixiApp) {
            this.pixiApp.destroy(true);
            this.pixiApp = null;
        }
    }
}
