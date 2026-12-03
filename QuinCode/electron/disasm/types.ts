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
