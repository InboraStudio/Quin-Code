// Binary file parser for PE executables
import { NtExecutable } from 'pe-library';

export interface BinaryInfo {
    fileSize: number;
    format: 'PE32' | 'PE32+' | 'Unknown';
    architecture: string;
    dosHeader?: DOSHeaderInfo;
    ntHeaders?: NtHeadersInfo;
    sections?: SectionInfo[];
    imports?: ImportInfo[];
    exports?: ExportInfo[];
    entryPoint?: number;
}

export interface DOSHeaderInfo {
    signature: string;
    bytesOnLastPage: number;
    pagesInFile: number;
    relocations: number;
    headerSizeInParagraphs: number;
    addressOfNewExeHeader: number;
}

export interface NtHeadersInfo {
    signature: string;
    machine: string;
    numberOfSections: number;
    timeDateStamp: number;
    timeDateStampFormatted: string;
    sizeOfOptionalHeader: number;
    characteristics: string[];
    imageBase: number;
    sectionAlignment: number;
    fileAlignment: number;
    sizeOfImage: number;
    sizeOfHeaders: number;
    subsystem: string;
}

export interface SectionInfo {
    name: string;
    virtualSize: number;
    virtualAddress: number;
    sizeOfRawData: number;
    pointerToRawData: number;
    characteristics: string[];
}

export interface ImportInfo {
    dll: string;
    functions: string[];
}

export interface ExportInfo {
    name: string;
    ordinal: number;
    address: number;
}

export interface ControlFlowGraph {
    nodes: CFGNode[];
    edges: CFGEdge[];
}

export interface CFGNode {
    id: string;
    address: number;
    instructions: string[];
    type: 'basic_block' | 'entry' | 'exit' | 'call' | 'return';
}

export interface CFGEdge {
    source: string;
    target: string;
    type: 'flow' | 'jump' | 'call' | 'return';
}

export class BinaryParseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BinaryParseError';
    }
}

export class BinaryParser {
    /**
     * Parse a PE executable file
     */
    static async parsePE(data: ArrayBuffer): Promise<BinaryInfo> {
        try {
            const uint8Array = new Uint8Array(data);

            // Parse using pe-library
            const exe = NtExecutable.from(uint8Array);

            const info: BinaryInfo = {
                fileSize: data.byteLength,
                format: this.detectPEFormat(exe),
                architecture: this.getArchitecture(exe),
                dosHeader: this.parseDOSHeader(exe),
                ntHeaders: this.parseNtHeaders(exe),
                sections: this.parseSections(exe),
                imports: this.parseImports(exe),
                exports: this.parseExports(exe),
                entryPoint: exe.newHeader?.optionalHeader?.addressOfEntryPoint || 0
            };

            return info;
        } catch (error) {
            throw new BinaryParseError(`Failed to parse PE file: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }

    /**
     * Check if a file is a valid PE executable
     */
    static isPE(data: ArrayBuffer): boolean {
        if (data.byteLength < 64) return false;

        const view = new DataView(data);
        const dosSignature = view.getUint16(0, true);

        // Check for MZ signature
        if (dosSignature !== 0x5A4D) return false;

        // Get offset to PE signature
        const peOffset = view.getUint32(60, true);
        if (peOffset + 4 > data.byteLength) return false;

        // Check for PE signature
        const peSignature = view.getUint32(peOffset, true);
        return peSignature === 0x00004550; // "PE\0\0"
    }

    /**
     * Generate a simple hex dump
     */
    static generateHexDump(data: ArrayBuffer, offset: number = 0, length: number = 256): string[] {
        const uint8Array = new Uint8Array(data);
        const lines: string[] = [];
        const end = Math.min(offset + length, uint8Array.length);

        for (let i = offset; i < end; i += 16) {
            const lineOffset = i.toString(16).padStart(8, '0').toUpperCase();
            const hexBytes: string[] = [];
            const asciiChars: string[] = [];

            for (let j = 0; j < 16; j++) {
                const idx = i + j;
                if (idx < end) {
                    const byte = uint8Array[idx];
                    hexBytes.push(byte.toString(16).padStart(2, '0').toUpperCase());
                    asciiChars.push(byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.');
                } else {
                    hexBytes.push('  ');
                    asciiChars.push(' ');
                }
            }

            const hex = hexBytes.join(' ');
            const ascii = asciiChars.join('');
            lines.push(`${lineOffset}  ${hex}  ${ascii}`);
        }

        return lines;
    }

    /**
     * Extract basic control flow information
     */
    static extractControlFlow(data: ArrayBuffer, entryPoint: number): ControlFlowGraph {
        // Simplified CFG extraction - in a real implementation, this would use a disassembler
        // For now, we'll create a basic structure
        const graph: ControlFlowGraph = {
            nodes: [
                {
                    id: 'entry',
                    address: entryPoint,
                    instructions: ['Entry Point'],
                    type: 'entry'
                }
            ],
            edges: []
        };

        return graph;
    }

    private static detectPEFormat(exe: NtExecutable): 'PE32' | 'PE32+' | 'Unknown' {
        try {
            const magic = exe.newHeader?.optionalHeader?.magic;
            if (magic === 0x10b) return 'PE32';
            if (magic === 0x20b) return 'PE32+';
        } catch (error) {
            console.warn('BinaryParser: Failed to detect PE format:', error);
        }
        return 'Unknown';
    }

    private static getArchitecture(exe: NtExecutable): string {
        try {
            const machine = exe.newHeader?.fileHeader?.machine;
            const machineTypes: { [key: number]: string } = {
                0x14c: 'x86',
                0x8664: 'x64',
                0x1c0: 'ARM',
                0xaa64: 'ARM64',
                0x1c4: 'ARMv7'
            };
            return machineTypes[machine || 0] || `Unknown (0x${machine?.toString(16)})`;
        } catch (error) {
            console.warn('BinaryParser: Failed to get architecture:', error);
            return 'Unknown';
        }
    }

    private static parseDOSHeader(exe: NtExecutable): DOSHeaderInfo | undefined {
        try {
            const dos = exe.dosHeader;
            if (!dos) return undefined;

            return {
                signature: 'MZ',
                bytesOnLastPage: (dos as any).bytesOnLastPage || 0,
                pagesInFile: (dos as any).pagesInFile || 0,
                relocations: (dos as any).relocations || 0,
                headerSizeInParagraphs: dos.headerSizeInParagraph || 0,
                addressOfNewExeHeader: dos.newHeaderAddress || 0
            };
        } catch (error) {
            console.warn('BinaryParser: Failed to parse DOS header:', error);
            return undefined;
        }
    }

    private static parseNtHeaders(exe: NtExecutable): NtHeadersInfo | undefined {
        try {
            const nt = exe.newHeader;
            if (!nt) return undefined;

            const characteristics = this.parseCharacteristics(nt.fileHeader?.characteristics || 0);
            const subsystem = this.parseSubsystem(nt.optionalHeader?.subsystem || 0);

            return {
                signature: 'PE',
                machine: this.getArchitecture(exe),
                numberOfSections: nt.fileHeader?.numberOfSections || 0,
                timeDateStamp: nt.fileHeader?.timeDateStamp || 0,
                timeDateStampFormatted: new Date((nt.fileHeader?.timeDateStamp || 0) * 1000).toISOString(),
                sizeOfOptionalHeader: nt.fileHeader?.sizeOfOptionalHeader || 0,
                characteristics,
                imageBase: nt.optionalHeader?.imageBase || 0,
                sectionAlignment: nt.optionalHeader?.sectionAlignment || 0,
                fileAlignment: nt.optionalHeader?.fileAlignment || 0,
                sizeOfImage: nt.optionalHeader?.sizeOfImage || 0,
                sizeOfHeaders: nt.optionalHeader?.sizeOfHeaders || 0,
                subsystem
            };
        } catch (error) {
            console.warn('BinaryParser: Failed to parse NT headers:', error);
            return undefined;
        }
    }

    private static parseSections(exe: NtExecutable): SectionInfo[] {
        try {
            const sections = exe.getAllSections();
            return sections.map((section: any) => ({
                name: section.info?.name || '',
                virtualSize: section.info?.virtualSize || 0,
                virtualAddress: section.info?.virtualAddress || 0,
                sizeOfRawData: section.info?.sizeOfRawData || 0,
                pointerToRawData: section.info?.pointerToRawData || 0,
                characteristics: this.parseSectionCharacteristics(section.info?.characteristics || 0)
            }));
        } catch (error) {
            console.warn('BinaryParser: Failed to parse sections:', error);
            return [];
        }
    }

    private static parseImports(exe: NtExecutable): ImportInfo[] {
        try {
            const imports: ImportInfo[] = [];
            // Simplified - in real implementation, would parse import directory table from sections
            // For now, return empty array
            return imports;
        } catch (error) {
            console.warn('BinaryParser: Failed to parse imports:', error);
            return [];
        }
    }

    private static parseExports(exe: NtExecutable): ExportInfo[] {
        try {
            // Simplified - in real implementation, would parse export directory table
            return [];
        } catch (error) {
            console.warn('BinaryParser: Failed to parse exports:', error);
            return [];
        }
    }

    private static parseCharacteristics(flags: number): string[] {
        const characteristics: string[] = [];
        const charMap: { [key: number]: string } = {
            0x0001: 'RELOCS_STRIPPED',
            0x0002: 'EXECUTABLE_IMAGE',
            0x0004: 'LINE_NUMS_STRIPPED',
            0x0008: 'LOCAL_SYMS_STRIPPED',
            0x0020: 'LARGE_ADDRESS_AWARE',
            0x0100: '32BIT_MACHINE',
            0x0200: 'DEBUG_STRIPPED',
            0x1000: 'SYSTEM',
            0x2000: 'DLL'
        };

        for (const [flag, name] of Object.entries(charMap)) {
            if (flags & Number(flag)) {
                characteristics.push(name);
            }
        }

        return characteristics;
    }

    private static parseSectionCharacteristics(flags: number): string[] {
        const characteristics: string[] = [];
        const charMap: { [key: number]: string } = {
            0x00000020: 'CODE',
            0x00000040: 'INITIALIZED_DATA',
            0x00000080: 'UNINITIALIZED_DATA',
            0x20000000: 'EXECUTE',
            0x40000000: 'READ',
            0x80000000: 'WRITE'
        };

        for (const [flag, name] of Object.entries(charMap)) {
            if (flags & Number(flag)) {
                characteristics.push(name);
            }
        }

        return characteristics;
    }

    private static parseSubsystem(subsystem: number): string {
        const subsystems: { [key: number]: string } = {
            1: 'NATIVE',
            2: 'WINDOWS_GUI',
            3: 'WINDOWS_CUI',
            7: 'POSIX_CUI',
            9: 'WINDOWS_CE_GUI',
            10: 'EFI_APPLICATION',
            11: 'EFI_BOOT_SERVICE_DRIVER',
            12: 'EFI_RUNTIME_DRIVER',
            13: 'EFI_ROM',
            14: 'XBOX'
        };

        return subsystems[subsystem] || `UNKNOWN (${subsystem})`;
    }
}
