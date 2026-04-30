// Deep View Visualizer - Data Structure Visualizer
import * as PIXI from 'pixi.js';
import { DataStructureNode } from '../types';

export class DataStructureVisualizer {
    private container: PIXI.Container;
    private nodeWidth: number = 60;
    private nodeHeight: number = 60;
    private spacing: number = 80;

    private colors = {
        node: 0x007acc,
        nodeBorder: 0x0e639c,
        nodeText: 0xffffff,
        edge: 0x6e6e6e,
        edgeHighlight: 0x4ec9b0,
        null: 0x3c3c3c
    };

    constructor(container: PIXI.Container) {
        this.container = new PIXI.Container();
        container.addChild(this.container);
    }

    /**
     * Update theme colors
     */
    updateTheme(theme: { [key: string]: string }): void {
        this.colors.node = parseInt(theme['accent-primary']?.replace('#', '0x') || '0x007acc');
        this.colors.nodeBorder = parseInt(theme['accent-secondary']?.replace('#', '0x') || '0x0e639c');
        this.colors.nodeText = parseInt(theme['text-primary']?.replace('#', '0x') || '0xffffff');
        this.colors.edge = parseInt(theme['text-muted']?.replace('#', '0x') || '0x6e6e6e');
        this.colors.edgeHighlight = parseInt(theme['success']?.replace('#', '0x') || '0x4ec9b0');
    }

    /**
     * Visualize a data structure
     */
    visualize(data: DataStructureNode, highlighted?: Set<string>): void {
        this.container.removeChildren();

        switch (data.type) {
            case 'array':
                this.visualizeArray(data, highlighted);
                break;
            case 'linkedlist':
                this.visualizeLinkedList(data, highlighted);
                break;
            case 'tree':
                this.visualizeTree(data, highlighted);
                break;
            case 'graph':
                this.visualizeGraph(data, highlighted);
                break;
            default:
                this.visualizeObject(data, highlighted);
        }
    }

    /**
     * Visualize array as horizontal boxes
     */
    private visualizeArray(data: DataStructureNode, highlighted?: Set<string>): void {
        const values = Array.isArray(data.value) ? data.value : [data.value];
        const boxWidth = 50;
        const boxHeight = 50;
        const startX = 0;
        const startY = 0;

        values.forEach((val, idx) => {
            const x = startX + idx * (boxWidth + 10);
            const y = startY;

            // Box
            const box = new PIXI.Graphics();
            const isHighlighted = highlighted?.has(`${idx}`) || false;
            box.lineStyle(2, isHighlighted ? this.colors.edgeHighlight : this.colors.nodeBorder);
            box.beginFill(this.colors.node, isHighlighted ? 0.8 : 0.5);
            box.drawRoundedRect(x, y, boxWidth, boxHeight, 6);
            box.endFill();
            this.container.addChild(box);

            // Value
            const text = new PIXI.Text(String(val), {
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 16,
                fill: this.colors.nodeText,
                fontWeight: 'bold'
            });
            text.x = x + (boxWidth - text.width) / 2;
            text.y = y + (boxHeight - text.height) / 2;
            this.container.addChild(text);

            // Index label
            const indexText = new PIXI.Text(String(idx), {
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 11,
                fill: this.colors.edge,
            });
            indexText.x = x + (boxWidth - indexText.width) / 2;
            indexText.y = y + boxHeight + 6;
            this.container.addChild(indexText);
        });
    }

    /**
     * Visualize linked list
     */
    private visualizeLinkedList(data: DataStructureNode, highlighted?: Set<string>): void {
        let current: DataStructureNode | undefined = data;
        let x = 0;
        const y = 0;

        while (current) {
            const isHighlighted = highlighted?.has(current.id) || false;

            // Node box
            const box = new PIXI.Graphics();
            box.lineStyle(2, isHighlighted ? this.colors.edgeHighlight : this.colors.nodeBorder);
            box.beginFill(this.colors.node, isHighlighted ? 0.8 : 0.5);
            box.drawRoundedRect(x, y, this.nodeWidth, this.nodeHeight, 6);
            box.endFill();
            this.container.addChild(box);

            // Value
            const text = new PIXI.Text(String(current.value), {
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 14,
                fill: this.colors.nodeText,
                fontWeight: 'bold'
            });
            text.x = x + (this.nodeWidth - text.width) / 2;
            text.y = y + (this.nodeHeight - text.height) / 2;
            this.container.addChild(text);

            // Arrow to next
            if (current.next) {
                const arrow = new PIXI.Graphics();
                arrow.lineStyle(2, this.colors.edge);
                arrow.moveTo(x + this.nodeWidth, y + this.nodeHeight / 2);
                arrow.lineTo(x + this.nodeWidth + 20, y + this.nodeHeight / 2);
                // Arrowhead
                arrow.lineTo(x + this.nodeWidth + 15, y + this.nodeHeight / 2 - 5);
                arrow.moveTo(x + this.nodeWidth + 20, y + this.nodeHeight / 2);
                arrow.lineTo(x + this.nodeWidth + 15, y + this.nodeHeight / 2 + 5);
                this.container.addChild(arrow);
            }

            x += this.nodeWidth + 30;
            current = current.next;
        }
    }

    /**
     * Visualize binary tree
     */
    private visualizeTree(data: DataStructureNode, highlighted?: Set<string>): void {
        this.renderTreeNode(data, 400, 50, 200, highlighted);
    }

    private renderTreeNode(
        node: DataStructureNode | undefined,
        x: number,
        y: number,
        offsetX: number,
        highlighted?: Set<string>
    ): void {
        if (!node) {
            // Null node
            const nullCircle = new PIXI.Graphics();
            nullCircle.lineStyle(2, this.colors.null);
            nullCircle.drawCircle(x, y, 8);
            this.container.addChild(nullCircle);
            return;
        }

        const isHighlighted = highlighted?.has(node.id) || false;

        // Draw edges to children first (behind nodes)
        if (node.left) {
            const leftX = x - offsetX;
            const leftY = y + 80;
            const line = new PIXI.Graphics();
            line.lineStyle(2, isHighlighted ? this.colors.edgeHighlight : this.colors.edge);
            line.moveTo(x, y + 25);
            line.lineTo(leftX, leftY - 25);
            this.container.addChild(line);
            this.renderTreeNode(node.left, leftX, leftY, offsetX / 2, highlighted);
        }

        if (node.right) {
            const rightX = x + offsetX;
            const rightY = y + 80;
            const line = new PIXI.Graphics();
            line.lineStyle(2, isHighlighted ? this.colors.edgeHighlight : this.colors.edge);
            line.moveTo(x, y + 25);
            line.lineTo(rightX, rightY - 25);
            this.container.addChild(line);
            this.renderTreeNode(node.right, rightX, rightY, offsetX / 2, highlighted);
        }

        // Draw node
        const circle = new PIXI.Graphics();
        circle.lineStyle(3, isHighlighted ? this.colors.edgeHighlight : this.colors.nodeBorder);
        circle.beginFill(this.colors.node, isHighlighted ? 0.9 : 0.6);
        circle.drawCircle(x, y, 25);
        circle.endFill();
        this.container.addChild(circle);

        // Value text
        const text = new PIXI.Text(String(node.value), {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 16,
            fill: this.colors.nodeText,
            fontWeight: 'bold'
        });
        text.anchor.set(0.5);
        text.x = x;
        text.y = y;
        this.container.addChild(text);
    }

    /**
     * Visualize graph (placeholder for complex implementation)
     */
    private visualizeGraph(data: DataStructureNode, highlighted?: Set<string>): void {
        // For now, render as a simple node
        // A full implementation would use force-directed layout
        const circle = new PIXI.Graphics();
        circle.beginFill(this.colors.node);
        circle.drawCircle(100, 100, 30);
        circle.endFill();
        this.container.addChild(circle);

        const text = new PIXI.Text('Graph', {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 12,
            fill: this.colors.nodeText
        });
        text.x = 70;
        text.y = 140;
        this.container.addChild(text);
    }

    /**
     * Visualize object (placeholder)
     */
    private visualizeObject(data: DataStructureNode, highlighted?: Set<string>): void {
        const text = new PIXI.Text(JSON.stringify(data.value, null, 2), {
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 12,
            fill: this.colors.nodeText
        });
        text.x = 10;
        text.y = 10;
        this.container.addChild(text);
    }

    /**
     * Position the visualizer
     */
    setPosition(x: number, y: number): void {
        this.container.x = x;
        this.container.y = y;
    }

    /**
     * Clear the visualizer
     */
    clear(): void {
        this.container.removeChildren();
    }
}
