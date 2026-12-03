/**
 * Result types of the disassembly service (mirrored in src/ui/lib/api.ts for the renderer).
 * Addresses are plain numbers: x64 virtual addresses fit comfortably below 2^53.
 */

export type DisasmArch = 'x86' | 'x64';

export interface DisasmSection {
    name: string;
    /** Virtual address (synthetic, laid out sequentially, for object files). */
    address: number;
    size: number;
    /** File offset of the raw data (0 when the section has no data in the file). */
    offset: number;
    rawSize: number;
    exec: boolean;
    read: boolean;
    write: boolean;
}

export type FunctionSource = 'entry' | 'export' | 'symbol' | 'pdata' | 'call';

export interface DisasmFunction {
    name: string;
    address: number;
    /** File offset of the first byte, or -1 when the address has no file backing. */
    offset: number;
    size?: number;
    source: FunctionSource;
}

export type DisasmAnalysis =
    | {
          ok: true;
          format: string;
          machine: string;
          arch: DisasmArch;
          bitness: 32 | 64;
          kind: 'executable' | 'library' | 'object';
          imageBase: number;
          entry: number | null;
          sections: DisasmSection[];
          functions: DisasmFunction[];
          /** True when discovery stopped early because of a work or time budget. */
          truncated: boolean;
          warnings: string[];
          elapsedMs: number;
      }
    | {
          ok: false;
          format: string | null;
          machine?: string;
          reason: string;
          sections?: DisasmSection[];
      };

export type InstructionKind = 'normal' | 'call' | 'jump' | 'cjump' | 'ret' | 'int' | 'invalid';

export interface DisasmInstruction {
    address: number;
    offset: number;
    size: number;
    /** Lower-case hex, no separators. */
    bytes: string;
    mnemonic: string;
    operands: string;
    kind: InstructionKind;
    /** Direct branch / call target. */
    target?: number;
    /** Name of the target (call/branch) or referenced data. */
    targetName?: string;
    /** Free-form annotation (string literal, import name, relocation). */
    comment?: string;
}

export interface DisasmBlock {
    start: number;
    /** Exclusive end address. */
    end: number;
    instructions: DisasmInstruction[];
}

export type EdgeKind = 'true' | 'false' | 'jump' | 'fallthrough';

export interface DisasmEdge {
    from: number;
    to: number;
    kind: EdgeKind;
}

export type DisasmFunctionGraph =
    | {
          ok: true;
          address: number;
          name: string;
          blocks: DisasmBlock[];
          edges: DisasmEdge[];
          /** Direct call targets found in the function, for navigation. */
          calls: { address: number; name: string }[];
          truncated: boolean;
      }
    | { ok: false; address: number; reason: string };

// ------------------------------------------------------------------ pseudocode

export interface PseudoLine {
    text: string;
    indent: number;
    /** Instruction addresses this line was lifted from (for linked selection). */
    addrs: number[];
}

export type DisasmPseudocode =
    | { ok: true; address: number; name: string; lines: PseudoLine[]; truncated: boolean; warnings: string[]; elapsedMs?: number }
    | { ok: false; address: number; reason: string };

// ------------------------------------------------------------------ dump / info

export interface InfoField {
    name: string;
    value: string;
    /** File range of the field, for hex selection. */
    offset?: number;
    size?: number;
    note?: string;
}

export interface InfoRow {
    cells: string[];
    offset?: number;
    size?: number;
    address?: number;
}

export interface InfoGroup {
    title: string;
    fields?: InfoField[];
    columns?: string[];
    rows?: InfoRow[];
    note?: string;
}

export interface InfoSection {
    name: string;
    address: number;
    size: number;
    offset: number;
    rawSize: number;
    perms: string;
    entropy: number;
}

export interface InfoImport {
    module: string;
    name: string;
    /** IAT slot (PE) / PLT stub (ELF) address, when known. */
    address: number | null;
    ordinal?: number;
}

export interface InfoExport {
    name: string;
    address: number | null;
    ordinal?: number;
    forwarder?: string;
}

export interface InfoType {
    kind: 'class' | 'struct' | 'symbol-class';
    name: string;
    /** Mangled / raw name as found in the file. */
    raw: string;
    source: 'msvc-rtti' | 'itanium-rtti' | 'symbols';
    address?: number;
    bases?: string[];
    vtables: { address: number; offset: number; methods: { address: number; name: string }[] }[];
}

export interface InfoResource {
    type: string;
    name: string;
    lang: number;
    offset: number;
    size: number;
    preview?: string;
}

export type DisasmInfo =
    | {
          ok: true;
          format: string;
          headers: InfoGroup[];
          sections: InfoSection[];
          imports: InfoImport[];
          exports: InfoExport[];
          libraries: string[];
          types: InfoType[];
          debug: InfoGroup[];
          rich: InfoGroup | null;
          resources: InfoResource[];
          warnings: string[];
      }
    | { ok: false; reason: string };

export interface InfoString {
    offset: number;
    address: number | null;
    length: number;
    encoding: 'ascii' | 'utf16';
    section: string;
    text: string;
    xrefs?: number;
}

export interface DisasmStrings {
    strings: InfoString[];
    truncated: boolean;
}

export interface DisasmXref {
    from: number;
    kind: 'call' | 'jump' | 'data' | 'offset';
    func: number | null;
    funcName: string | null;
    text: string;
}

export interface DisasmAnnotations {
    names: Record<string, string>;
    comments: Record<string, string>;
}
