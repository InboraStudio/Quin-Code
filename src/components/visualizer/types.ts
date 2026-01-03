// Deep View Visualizer - Type Definitions

import * as PIXI from 'pixi.js';

export interface ExecutionState {
    line: number;
    variables: Map<string, VariableInfo>;
    callStack: CallFrame[];
    step: number;
    isRunning: boolean;
}

export interface VariableInfo {
    name: string;
    value: any;
    type: string;
    scope: string;
    memoryRef?: string;
    isPointer?: boolean;
}

export interface CallFrame {
    functionName: string;
    line: number;
    variables: Map<string, VariableInfo>;
    params: any[];
    returnValue?: any;
}

export interface VisualizationConfig {
    speed: number; // 1-100
    theme: 'dark' | 'light';
    showMemory: boolean;
    showCallStack: boolean;
    showTimeline: boolean;
    autoPlay: boolean;
    maxSteps: number;
}

export interface DataStructureNode {
    id: string;
    value: any;
    type: 'array' | 'object' | 'tree' | 'graph' | 'linkedlist';
    children?: DataStructureNode[];
    next?: DataStructureNode;
    left?: DataStructureNode;
    right?: DataStructureNode;
    edges?: { to: string; label?: string }[];
}

export interface AnimationState {
    from: any;
    to: any;
    progress: number;
    duration: number;
    easing: (t: number) => number;
}

export type VisualizerMode = 'idle' | 'running' | 'paused' | 'stepping' | 'finished';
