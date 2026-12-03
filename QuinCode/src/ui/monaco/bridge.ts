/**
 * Bridges app keybindings into Monaco:
 *  - chord bindings of app commands ("mod+k mod+o") — Monaco owns chord handling inside the editor;
 *  - user bindings for Monaco actions ("editor.action.*").
 * Re-registered whenever bindings change.
 */
import * as monaco from 'monaco-editor';
import { effectiveBindings } from '../commands/keybindings';
import { executeCommand } from '../commands/registry';
import { useSettings } from '../store/settings';
import { bindingToMonaco } from './setup';

let disposables: monaco.IDisposable[] = [];
let lastSig = '';

function apply() {
    const bindings = effectiveBindings();
    const sig = JSON.stringify(bindings);
    if (sig === lastSig) return;
    lastSig = sig;
    disposables.forEach((d) => d.dispose());
    disposables = [];
    const rules: monaco.editor.IKeybindingRule[] = [];
    for (const [id, binding] of Object.entries(bindings)) {
        const kb = bindingToMonaco(binding);
        if (kb === null) continue;
        if (id.startsWith('editor.action.')) {
            rules.push({ keybinding: kb, command: id, when: 'editorTextFocus' });
        } else if (binding.includes(' ')) {
            const cmdId = `qc.app.${id}`;
            disposables.push(monaco.editor.addCommand({ id: cmdId, run: () => void executeCommand(id) }));
            rules.push({ keybinding: kb, command: cmdId });
        }
    }
    disposables.push(monaco.editor.addKeybindingRules(rules));
}

let installed = false;
export function installMonacoKeybindingBridge() {
    if (installed) return;
    installed = true;
    apply();
    useSettings.subscribe((s, prev) => {
        if (s.overrides['keybindings.custom'] !== prev.overrides['keybindings.custom'] || s.overrides['keybindings.preset'] !== prev.overrides['keybindings.preset']) apply();
    });
}
