// Deep View Visualizer - Variable Grid Visualizer
import * as PIXI from 'pixi.js';
import { VariableInfo } from '../types';

export class VariableGridVisualizer {
    private container: PIXI.Container;
    private variables: Map<string, PIXI.Container> = new Map();
    private gridWidth: number = 300;
    private cellHeight: number = 40;
    private padding: number = 12;

    // Theme colors (will be updated from CSS variables)
    private colors = {
        background: 0x191919,
        border: 0x3c3c3c,
        text: 0xcccccc,
        number: 0x4ec9b0,
        string: 0xdcdcaa,
        boolean: 0x569cd6,
        object: 0xc586c0,
        array: 0x4fc1ff,
        null: 0x6e6e6e,
        undefined: 0x6e6e6e,
        highlight: 0x007acc
    };

    constructor(container: PIXI.Container) {
        this.container = new PIXI.Container();
        container.addChild(this.container);
    }

    /**
     * Update theme colors from CSS variables
     */
    updateTheme(theme: { [key: string]: string }): void {
        this.colors.background = parseInt(theme['bg-secondary']?.replace('#', '0x') || '0x191919');
        this.colors.border = parseInt(theme['border-color']?.replace('#', '0x') || '0x3c3c3c');
        this.colors.text = parseInt(theme['text-primary']?.replace('#', '0x') || '0xcccccc');
        this.colors.number = parseInt(theme['success']?.replace('#', '0x') || '0x4ec9b0');
        this.colors.string = parseInt(theme['warning']?.replace('#', '0x') || '0xdcdcaa');
        this.colors.boolean = parseInt(theme['info']?.replace('#', '0x') || '0x569cd6');
        this.colors.highlight = parseInt(theme['accent-primary']?.replace('#', '0x') || '0x007acc');
    }

    /**
     * Render variables in a beautiful grid
     */
    render(variables: Map<string, VariableInfo>, changedVars?: Set<string>): void {
        this.container.removeChildren();
        this.variables.clear();

        let yOffset = 0;

        // Group variables by scope
        const grouped = this.groupByScope(variables);

        grouped.forEach((vars, scope) => {
            // Scope header
            const scopeHeader = this.createScopeHeader(scope, yOffset);
            this.container.addChild(scopeHeader);
            yOffset += this.cellHeight;

            // Render each variable
            vars.forEach(varInfo => {
                const varContainer = this.createVariableCell(
                    varInfo,
                    yOffset,
                    changedVars?.has(varInfo.name) || false
                );
                this.container.addChild(varContainer);
                this.variables.set(varInfo.name, varContainer);
                yOffset += this.cellHeight;
            });

            yOffset += 8; // Spacing between scopes
        });
    }

    /**
     * Group variables by scope
     */
    private groupByScope(variables: Map<string, VariableInfo>): Map<string, VariableInfo[]> {
        const grouped = new Map<string, VariableInfo[]>();

        variables.forEach(varInfo => {
            const scope = varInfo.scope || 'global';
            if (!grouped.has(scope)) {
                grouped.set(scope, []);
            }
            grouped.get(scope)!.push(varInfo);
        });

        return grouped;
    }

    /**
     * Create scope header
     */
    private createScopeHeader(scope: string, y: number): PIXI.Container {
        const container = new PIXI.Container();
        container.y = y;

        // Background
        const bg = new PIXI.Graphics();
        bg.beginFill(this.colors.highlight, 0.2);
        bg.drawRoundedRect(0, 0, this.gridWidth, this.cellHeight - 4, 6);
        bg.endFill();
        container.addChild(bg);

        // Scope name
        const text = new PIXI.Text(scope.toUpperCase(), {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11,
            fill: this.colors.highlight,
            fontWeight: 'bold'
        });
        text.x = this.padding;
        text.y = (this.cellHeight - 4 - text.height) / 2;
        container.addChild(text);

        return container;
    }

    /**
     * Create a variable cell
     */
    private createVariableCell(varInfo: VariableInfo, y: number, isHighlighted: boolean): PIXI.Container {
        const container = new PIXI.Container();
        container.y = y;

        // Background
        const bg = new PIXI.Graphics();
        bg.beginFill(this.colors.background);
        bg.lineStyle(1, isHighlighted ? this.colors.highlight : this.colors.border);
        bg.drawRoundedRect(0, 0, this.gridWidth, this.cellHeight - 4, 6);
        bg.endFill();
        container.addChild(bg);

        // Variable name
        const nameText = new PIXI.Text(varInfo.name, {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 13,
            fill: this.colors.text,
            fontWeight: '500'
        });
        nameText.x = this.padding;
        nameText.y = this.padding / 2;
        container.addChild(nameText);

        // Type indicator
        const typeColor = this.getTypeColor(varInfo.type);
        const typeText = new PIXI.Text(varInfo.type, {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 10,
            fill: typeColor,
            fontStyle: 'italic'
        });
        typeText.x = this.padding;
        typeText.y = nameText.y + nameText.height + 2;
        container.addChild(typeText);

        // Value
        const valueStr = this.formatValue(varInfo.value, varInfo.type);
        const valueText = new PIXI.Text(valueStr, {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 12,
            fill: typeColor,
            wordWrap: true,
            wordWrapWidth: this.gridWidth - this.padding * 2
        });
        valueText.x = this.gridWidth - this.padding - valueText.width;
        valueText.y = this.padding / 2;
        container.addChild(valueText);

        // Highlight animation if changed
        if (isHighlighted) {
            this.animateHighlight(container);
        }

        return container;
    }

    /**
     * Get color for variable type
     */
    private getTypeColor(type: string): number {
        switch (type) {
            case 'number': return this.colors.number;
            case 'string': return this.colors.string;
            case 'boolean': return this.colors.boolean;
            case 'object': return this.colors.object;
            case 'array': return this.colors.array;
            case 'null': return this.colors.null;
            case 'undefined': return this.colors.undefined;
            default: return this.colors.text;
        }
    }

    /**
     * Format value for display
     */
    private formatValue(value: any, type: string): string {
        if (type === 'null') return 'null';
        if (type === 'undefined') return 'undefined';
        if (type === 'string') return `"${value}"`;
        if (type === 'array') {
            const arr = value as any[];
            if (arr.length === 0) return '[]';
            if (arr.length > 5) return `[${arr.slice(0, 3).join(', ')}... +${arr.length - 3}]`;
            return `[${arr.join(', ')}]`;
        }
        if (type === 'object') {
            const keys = Object.keys(value);
            if (keys.length === 0) return '{}';
            if (keys.length > 3) return `{${keys.slice(0, 3).join(', ')}... +${keys.length - 3}}`;
            return `{${keys.join(', ')}}`;
        }
        return String(value);
    }

    /**
     * Animate highlight effect
     */
    private animateHighlight(container: PIXI.Container): void {
        let alpha = 1.0;
        const pulse = () => {
            alpha -= 0.05;
            if (alpha <= 0.3) alpha = 1.0;
            // Note: In a real implementation, this would use PIXI ticker
        };
    }

    /**
     * Position the grid
     */
    setPosition(x: number, y: number): void {
        this.container.x = x;
        this.container.y = y;
    }

    /**
     * Clear the grid
     */
    clear(): void {
        this.container.removeChildren();
        this.variables.clear();
    }
}
