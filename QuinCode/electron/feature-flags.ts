/**
 * Feature Flags System for QuinCode
 * 
 * Provides runtime configuration through feature flags stored in user data directory.
 * Flags can be toggled without rebuilding the application.
 */

import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

export interface FeatureFlags {
    // CLI Features
    cliSupport: boolean;
    cliReuseWindow: boolean;
    cliVerboseLogging: boolean;

    // Windows Integration
    contextMenuEnabled: boolean;
    fileAssociationsEnabled: boolean;
    protocolHandlerEnabled: boolean;

    // Future extensibility
    [key: string]: boolean;
}

const DEFAULT_FLAGS: FeatureFlags = {
    cliSupport: true,
    cliReuseWindow: true,
    cliVerboseLogging: false,
    contextMenuEnabled: true,
    fileAssociationsEnabled: true,
    protocolHandlerEnabled: true,
};

export class FeatureFlagManager {
    private static instance: FeatureFlagManager;
    private flags: FeatureFlags;
    private flagsPath: string;

    private constructor() {
        const userDataPath = app.getPath('userData');
        const quinCodeDir = path.join(userDataPath, 'QuinCode');

        // Ensure directory exists
        if (!fs.existsSync(quinCodeDir)) {
            fs.mkdirSync(quinCodeDir, { recursive: true });
        }

        this.flagsPath = path.join(quinCodeDir, 'features.json');
        this.flags = this.loadFlags();
    }

    public static getInstance(): FeatureFlagManager {
        if (!FeatureFlagManager.instance) {
            FeatureFlagManager.instance = new FeatureFlagManager();
        }
        return FeatureFlagManager.instance;
    }

    private loadFlags(): FeatureFlags {
        try {
            if (fs.existsSync(this.flagsPath)) {
                const data = fs.readFileSync(this.flagsPath, 'utf-8');
                const loadedFlags = JSON.parse(data);

                // Merge with defaults to handle new flags
                return { ...DEFAULT_FLAGS, ...loadedFlags };
            }
        } catch (error) {
            console.error('Error loading feature flags:', error);
        }

        // Save default flags if file doesn't exist
        this.saveFlags(DEFAULT_FLAGS);
        return { ...DEFAULT_FLAGS };
    }

    private saveFlags(flags: FeatureFlags): void {
        try {
            fs.writeFileSync(this.flagsPath, JSON.stringify(flags, null, 2), 'utf-8');
        } catch (error) {
            console.error('Error saving feature flags:', error);
        }
    }

    public getFlag(flagName: keyof FeatureFlags): boolean {
        return this.flags[flagName] ?? false;
    }

    public setFlag(flagName: keyof FeatureFlags, value: boolean): void {
        this.flags[flagName] = value;
        this.saveFlags(this.flags);
    }

    public getAllFlags(): Readonly<FeatureFlags> {
        return { ...this.flags };
    }

    public resetToDefaults(): void {
        this.flags = { ...DEFAULT_FLAGS };
        this.saveFlags(this.flags);
    }

    public isCliEnabled(): boolean {
        return this.getFlag('cliSupport');
    }

    public shouldReuseWindow(): boolean {
        return this.getFlag('cliReuseWindow');
    }

    public isVerboseLogging(): boolean {
        return this.getFlag('cliVerboseLogging');
    }
}

// Export singleton instance
export const featureFlags = FeatureFlagManager.getInstance();
