/** Layout & transient UI state. */
import { create } from 'zustand';

export type SidebarView = 'explorer' | 'search' | 'assets' | 'outline';
export type PanelTab = 'terminal' | 'problems' | 'output';
export type PaletteMode = 'commands' | 'files' | 'line' | 'symbols' | null;

interface UIState {
    sidebarView: SidebarView;
    sidebarVisible: boolean;
    panelVisible: boolean;
    panelMaximized: boolean;
    panelTab: PanelTab;
    palette: PaletteMode;
    paletteQuery: string;
    zen: boolean;
    cursor: { line: number; column: number; selected: number; selections: number };
    problems: { errors: number; warnings: number };
    searchQuery: string;
    searchFocusNonce: number;
}

export const useUI = create<UIState>(() => ({
    sidebarView: 'explorer',
    sidebarVisible: true,
    panelVisible: false,
    panelMaximized: false,
    panelTab: 'terminal',
    palette: null,
    paletteQuery: '',
    zen: false,
    cursor: { line: 1, column: 1, selected: 0, selections: 1 },
    problems: { errors: 0, warnings: 0 },
    searchQuery: '',
    searchFocusNonce: 0,
}));

export function showSidebarView(view: SidebarView) {
    const s = useUI.getState();
    if (s.sidebarVisible && s.sidebarView === view) useUI.setState({ sidebarVisible: false });
    else useUI.setState({ sidebarView: view, sidebarVisible: true, zen: false });
}

export function toggleSidebar() {
    useUI.setState((s) => ({ sidebarVisible: !s.sidebarVisible }));
}

export function togglePanel(tab?: PanelTab) {
    const s = useUI.getState();
    if (tab && s.panelVisible && s.panelTab !== tab) useUI.setState({ panelTab: tab });
    else useUI.setState({ panelVisible: !s.panelVisible, ...(tab ? { panelTab: tab } : {}) });
}

export function showPanel(tab: PanelTab) {
    useUI.setState({ panelVisible: true, panelTab: tab });
}

export function openPalette(mode: Exclude<PaletteMode, null>, query = '') {
    useUI.setState({ palette: mode, paletteQuery: query });
}

export function closePalette() {
    useUI.setState({ palette: null, paletteQuery: '' });
}

export function focusSearch(query?: string) {
    useUI.setState((s) => ({ sidebarView: 'search', sidebarVisible: true, searchFocusNonce: s.searchFocusNonce + 1, ...(query !== undefined ? { searchQuery: query } : {}) }));
}
