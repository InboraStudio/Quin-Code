/**
 * Renderer-side helpers for the disassembly views: address lookups, operand tokenising,
 * block text measurement and the muted syntax palette (dark + light).
 */
import type { DisasmBlock, DisasmFunction, DisasmInstruction, DisasmSection } from '@/ui/lib/api';

export const hexAddr = (n: number) => n.toString(16);
export const hexOff = (n: number, pad = 8) => n.toString(16).toUpperCase().padStart(pad, '0');

/** Syntax colours as CSS variables, set on the pane root. Muted on purpose. */
export const ASM_THEME =
    '[--asm-mnem:#d6d6dc] [--asm-flow:#9fb4d8] [--asm-reg:#93bccd] [--asm-num:#b3cf9c] [--asm-name:#d9c58f] [--asm-kw:#85858f] [--asm-cmt:#7f8a7f] [--asm-addr:#6e6e78] ' +
    '[--edge-true:#5c9f6b] [--edge-false:#b8625d] [--edge-jump:#6488c4] ' +
    '[.light_&]:[--asm-mnem:#26262b] [.light_&]:[--asm-flow:#2f5ea8] [.light_&]:[--asm-reg:#2a6b86] [.light_&]:[--asm-num:#3c7a34] [.light_&]:[--asm-name:#8a5b00] [.light_&]:[--asm-kw:#8b8b95] [.light_&]:[--asm-cmt:#6b7a6b] [.light_&]:[--asm-addr:#a0a0a8] ' +
    '[.light_&]:[--edge-true:#2f8a46] [.light_&]:[--edge-false:#c0453b] [.light_&]:[--edge-jump:#2f68c0] ' +
    // pseudocode (C)
    '[--c-kw:#a995c9] [--c-type:#7fb0a6] [--c-str:#cfa27e] [--c-var:#cfd0d8] [--c-fn:#d9c58f] [--c-num:#b3cf9c] [--c-cmt:#7f8a7f] ' +
    '[.light_&]:[--c-kw:#7a3fa8] [.light_&]:[--c-type:#1f7a6c] [.light_&]:[--c-str:#a3521b] [.light_&]:[--c-var:#26262b] [.light_&]:[--c-fn:#8a5b00] [.light_&]:[--c-num:#3c7a34] [.light_&]:[--c-cmt:#6b7a6b]';

export const EDGE_COLOR: Record<string, string> = {
    true: 'var(--edge-true)',
    false: 'var(--edge-false)',
    jump: 'var(--edge-jump)',
    fallthrough: 'var(--edge-jump)',
};

const REGS = new Set(
    (
        'rax rbx rcx rdx rsi rdi rbp rsp r8 r9 r10 r11 r12 r13 r14 r15 eax ebx ecx edx esi edi ebp esp ax bx cx dx si di bp sp al bl cl dl ah bh ch dh sil dil bpl spl ' +
        'r8d r9d r10d r11d r12d r13d r14d r15d r8w r9w r10w r11w r12w r13w r14w r15w r8b r9b r10b r11b r12b r13b r14b r15b rip eip cs ds es fs gs ss ' +
        'cr0 cr2 cr3 cr4 cr8 dr0 dr1 dr2 dr3 dr6 dr7 st k0 k1 k2 k3 k4 k5 k6 k7'
    ).split(' '),
);
const KEYWORDS = new Set('byte word dword qword tword oword xmmword ymmword zmmword fword mmword ptr short near far offset bcst'.split(' '));

export type TokenKind = 'reg' | 'num' | 'kw' | 'name' | 'punct';
export interface Token {
    kind: TokenKind;
    text: string;
}

const isReg = (w: string) => REGS.has(w) || /^(x|y|z)mm\d{1,2}$/.test(w) || /^mm\d$/.test(w) || /^st\(\d\)$/.test(w);

/** Splits an Intel-syntax operand string into coloured tokens. */
export function tokenize(operands: string): Token[] {
    const out: Token[] = [];
    const re = /(0x[0-9a-f]+|\b\d+\b)|([A-Za-z_.$?@][\w.$?@:<>`'~]*)|(\s+|[^\sA-Za-z0-9_.$?@]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(operands))) {
        if (m[1]) out.push({ kind: 'num', text: m[1] });
        else if (m[2]) {
            const w = m[2];
            out.push({ kind: isReg(w) ? 'reg' : KEYWORDS.has(w) ? 'kw' : 'name', text: w });
        } else out.push({ kind: 'punct', text: m[3] });
    }
    return out;
}

export const TOKEN_COLOR: Record<TokenKind, string> = {
    reg: 'var(--asm-reg)',
    num: 'var(--asm-num)',
    kw: 'var(--asm-kw)',
    name: 'var(--asm-name)',
    punct: 'var(--asm-kw)',
};

export const mnemonicColor = (ins: DisasmInstruction) => (ins.kind === 'call' || ins.kind === 'jump' || ins.kind === 'cjump' || ins.kind === 'ret' ? 'var(--asm-flow)' : 'var(--asm-mnem)');

// ------------------------------------------------------------------ block metrics

export const BLOCK = {
    fontSize: 12,
    lineH: 16,
    padX: 8,
    padY: 5,
    mnemonicCols: 8,
    maxCols: 110,
};

export interface BlockTextOptions {
    showAddress: boolean;
    addressDigits: number;
}

export const instructionText = (ins: DisasmInstruction) => ins.mnemonic.padEnd(BLOCK.mnemonicCols - 1) + ' ' + ins.operands + (ins.comment ? `  ; ${ins.comment}` : '');

export function blockColumns(block: DisasmBlock, label: string | null, opts: BlockTextOptions): number {
    let cols = label ? label.length + 1 : 0;
    const addr = opts.showAddress ? opts.addressDigits + 2 : 0;
    for (const ins of block.instructions) cols = Math.max(cols, addr + instructionText(ins).length);
    return Math.min(cols, BLOCK.maxCols);
}

export function blockSize(block: DisasmBlock, label: string | null, opts: BlockTextOptions, charW: number) {
    const lines = block.instructions.length + (label ? 1 : 0);
    return {
        width: Math.ceil(blockColumns(block, label, opts) * charW + BLOCK.padX * 2 + 2),
        height: lines * BLOCK.lineH + BLOCK.padY * 2 + 2,
    };
}

/** Measures the monospace advance of the editor font once. */
let measuredCharW = 0;
export function monoCharWidth(): number {
    if (measuredCharW) return measuredCharW;
    try {
        const c = document.createElement('canvas').getContext('2d');
        if (c) {
            const family = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace';
            c.font = `${BLOCK.fontSize}px ${family}`;
            measuredCharW = c.measureText('0123456789abcdef').width / 16;
        }
    } catch {
        /* ignore */
    }
    if (!measuredCharW || !Number.isFinite(measuredCharW)) measuredCharW = BLOCK.fontSize * 0.6;
    return measuredCharW;
}

// ------------------------------------------------------------------ lookups

export function sectionForOffset(sections: DisasmSection[], off: number): DisasmSection | undefined {
    return sections.find((s) => s.rawSize > 0 && off >= s.offset && off < s.offset + s.rawSize);
}

export function offsetToVa(sections: DisasmSection[], off: number): number | null {
    const s = sectionForOffset(sections, off);
    return s ? s.address + (off - s.offset) : null;
}

/** Function containing `va` (sorted list). Uses the size when known, else the next start. */
export function functionAt(functions: DisasmFunction[], sections: DisasmSection[], va: number): DisasmFunction | null {
    let lo = 0;
    let hi = functions.length - 1;
    let idx = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (functions[mid].address <= va) {
            idx = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    if (idx < 0) return null;
    // Nested / overlapping entries: walk back a little for one whose size covers va.
    for (let k = idx; k >= Math.max(0, idx - 4); k--) {
        const f = functions[k];
        if (f.size && va < f.address + f.size) return f;
    }
    const f = functions[idx];
    if (f.size) return null;
    const next = functions[idx + 1];
    const sec = sections.find((s) => f.address >= s.address && f.address < s.address + s.size);
    if (!sec || va >= sec.address + sec.size) return null;
    return !next || va < next.address ? f : null;
}

export function findInstruction(blocks: DisasmBlock[], offset: number): { block: DisasmBlock; ins: DisasmInstruction } | null {
    for (const block of blocks) {
        for (const ins of block.instructions) if (ins.offset >= 0 && offset >= ins.offset && offset < ins.offset + ins.size) return { block, ins };
    }
    return null;
}
