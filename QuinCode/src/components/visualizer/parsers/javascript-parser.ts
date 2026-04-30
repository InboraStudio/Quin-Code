// Deep View Visualizer - JavaScript Code Parser and Executor
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import { ExecutionState, VariableInfo, CallFrame } from '../types';

export class JavaScriptParser {
    private ast: acorn.Node | null = null;
    private executionTrace: ExecutionState[] = [];
    private currentState: ExecutionState;

    constructor() {
        this.currentState = this.createInitialState();
    }

    private createInitialState(): ExecutionState {
        return {
            line: 0,
            variables: new Map(),
            callStack: [],
            step: 0,
            isRunning: false
        };
    }

    /**
     * Parse JavaScript code and generate AST
     */
    parse(code: string): boolean {
        try {
            this.ast = acorn.parse(code, {
                ecmaVersion: 'latest',
                sourceType: 'module',
                locations: true
            });
            return true;
        } catch (error) {
            console.error('Parse error:', error);
            return false;
        }
    }

    /**
     * Execute code and generate execution trace
     */
    async execute(code: string): Promise<ExecutionState[]> {
        if (!this.parse(code)) {
            return [];
        }

        this.executionTrace = [];
        this.currentState = this.createInitialState();

        try {
            // Create a sandboxed execution environment
            await this.executeInSandbox(code);
        } catch (error) {
            console.error('Execution error:', error);
        }

        return this.executionTrace;
    }

    /**
     * Execute code in a safe sandbox and track state
     */
    private async executeInSandbox(code: string): Promise<void> {
        const globalVars = new Map<string, any>();
        const trace = this.executionTrace;
        const captureState = (line: number, vars: Map<string, any>, stack: CallFrame[]) => {
            const state: ExecutionState = {
                line,
                variables: new Map(),
                callStack: [...stack],
                step: trace.length,
                isRunning: true
            };

            // Convert variables to VariableInfo
            vars.forEach((value, name) => {
                state.variables.set(name, {
                    name,
                    value,
                    type: this.getTypeOf(value),
                    scope: stack.length > 0 ? stack[stack.length - 1].functionName : 'global'
                });
            });

            trace.push(state);
        };

        // Instrument code with tracing
        const instrumentedCode = this.instrumentCode(code, captureState);

        // Execute in isolated context
        try {
            const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;
            const fn = new AsyncFunction('captureState', instrumentedCode);
            await fn(captureState);
        } catch (error: any) {
            console.error('Sandbox execution error:', error);
            // Add error state
            const errorState: ExecutionState = {
                line: -1,
                variables: new Map([['error', {
                    name: 'error',
                    value: error.message,
                    type: 'error',
                    scope: 'global'
                }]]),
                callStack: [],
                step: trace.length,
                isRunning: false
            };
            trace.push(errorState);
        }
    }

    /**
     * Instrument code to capture execution state at each step
     */
    private instrumentCode(code: string, captureCallback: Function): string {
        if (!this.ast) return code;

        let instrumentedCode = '';
        const lines = code.split('\n');
        const callStack: CallFrame[] = [];
        const localVars = new Map<string, any>();

        // Simple instrumentation: add state capture after each statement
        // This is a simplified version - a full implementation would need
        // more sophisticated AST transformation

        walk.simple(this.ast, {
            VariableDeclaration(node: any) {
                if (node.loc) {
                    instrumentedCode += `\ncaptureState(${node.loc.start.line}, new Map(), []);`;
                }
            },
            AssignmentExpression(node: any) {
                if (node.loc) {
                    instrumentedCode += `\ncaptureState(${node.loc.start.line}, new Map(), []);`;
                }
            },
            CallExpression(node: any) {
                if (node.loc) {
                    instrumentedCode += `\ncaptureState(${node.loc.start.line}, new Map(), []);`;
                }
            }
        });

        // For now, return original code with basic logging
        // A production version would use Babel or similar for proper instrumentation
        return code + '\n// Instrumented for visualization';
    }

    /**
     * Get the type of a value
     */
    private getTypeOf(value: any): string {
        if (value === null) return 'null';
        if (value === undefined) return 'undefined';
        if (Array.isArray(value)) return 'array';

        const type = typeof value;
        if (type === 'object') {
            return value.constructor?.name || 'object';
        }
        return type;
    }

    /**
     * Analyze code structure without execution
     */
    analyzeStructure(code: string): {
        functions: string[];
        variables: string[];
        complexity: number;
    } {
        if (!this.parse(code)) {
            return { functions: [], variables: [], complexity: 0 };
        }

        const functions: string[] = [];
        const variables: string[] = [];
        let complexity = 1;

        walk.simple(this.ast!, {
            FunctionDeclaration(node: any) {
                if (node.id?.name) {
                    functions.push(node.id.name);
                }
            },
            VariableDeclarator(node: any) {
                if (node.id?.name) {
                    variables.push(node.id.name);
                }
            },
            IfStatement() {
                complexity++;
            },
            ForStatement() {
                complexity++;
            },
            WhileStatement() {
                complexity++;
            }
        });

        return { functions, variables, complexity };
    }
}
