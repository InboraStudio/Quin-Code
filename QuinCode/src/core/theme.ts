// Theme Manager - Handle dark/light themes

import { SettingsManager } from './settings';

export class ThemeManager {
    private settingsManager: SettingsManager;
    private currentTheme: string = 'dark';

    constructor(settingsManager: SettingsManager) {
        this.settingsManager = settingsManager;
    }

    init(): void {
        const settings = this.settingsManager.getSettings();
        this.currentTheme = settings.theme.current || 'dark';
        this.applyTheme(this.currentTheme);
        this.setSidebarOpacity(settings.theme.sidebarOpacity ?? 60);
    }

    setSidebarOpacity(opacity: number): void {
        document.documentElement.style.setProperty('--sidebar-opacity', String(opacity));
    }

    setTheme(theme: string): void {
        this.currentTheme = theme;
        this.applyTheme(theme);
        this.settingsManager.update({ theme: { current: theme } });
    }

    toggle(): void {
        const newTheme = this.currentTheme === 'dark' ? 'light' : 'dark';
        this.setTheme(newTheme);
        this.updateThemeButton();
    }

    getCurrentTheme(): string {
        return this.currentTheme;
    }

    private applyTheme(theme: string): void {
        document.documentElement.setAttribute('data-theme', theme);
        document.body.classList.remove('theme-dark', 'theme-light');
        document.body.classList.add(`theme-${theme}`);
        this.updateThemeButton();

        // Notify other components
        window.dispatchEvent(new CustomEvent('theme-changed', { detail: { theme } }));
        
        // Ensure opacity is applied on theme change
        const settings = this.settingsManager.getSettings();
        this.setSidebarOpacity(settings.theme.sidebarOpacity ?? 60);
    }

    private updateThemeButton(): void {
        const btn = document.getElementById('btn-theme');
        if (btn) {
            const icon = btn.querySelector('.material-icons');
            if (icon) {
                icon.textContent = this.currentTheme === 'dark' ? 'light_mode' : 'dark_mode';
            }
        }
    }
}
