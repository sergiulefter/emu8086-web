/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { ExeInfo } from './exe';

export class AsmError extends Error {
  constructor(message: string, readonly line: number, readonly col: number, readonly length = 1) {
    super(message);
  }
}

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  severity: Severity;
  message: string;
  /** 1-based line and column in the original source. */
  line: number;
  col: number;
  length: number;
}

export type OutputType = 'com' | 'bin' | 'exe';

export interface SourceMapEntry {
  line: number;
  /** Offset of the first emitted byte in its segment. */
  address: number;
  /** Paragraph of that segment, relative to the load segment (programs with SEGMENT, .DATA, …; 0 otherwise). */
  segment: number;
  length: number;
  /** True for DB/DW data, false for instructions. */
  isData: boolean;
}

export interface SymbolInfo {
  name: string;
  kind: 'label' | 'var' | 'const' | 'proc' | 'segment';
  /** Offset, constant value, or the paragraph of a segment. */
  value: number;
  /** Paragraph of the segment holding the name, relative to the load segment (0 for constants). */
  segment: number;
  /** Name of that segment, '' outside SEGMENT … ENDS. */
  segmentName: string;
  /** Element size for variables (1 = DB, 2 = DW, 4 = DD, 8 = DQ, 10 = DT). */
  size: number;
  /** Number of elements reserved by the defining directive. */
  count: number;
  line: number;
}

/** Bytes to load at a physical address before a BIN program starts. */
export interface MemoryPreset {
  address: number;
  bytes: Uint8Array;
}

export interface AssembleResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  outputType: OutputType;
  /** Offset of bytes[0] within the load segment (100h for COM). */
  origin: number;
  /** The program as loaded; an EXE file is this image after its header (`buildExe`). */
  bytes: Uint8Array;
  /** Header fields and relocations of an EXE program. */
  exe?: ExeInfo;
  /** Entry offset (END label, or origin). */
  entry: number;
  sourceMap: SourceMapEntry[];
  symbols: SymbolInfo[];
  /** Human-readable notes (e.g. automatic long-jump conversions). */
  notes: string[];
  /** BIN loader settings from #LOAD_SEGMENT=...#, #CS=...# etc. (hex values). */
  binf: Record<string, number>;
  /** #MEM entries in source order; separate from the executable image. */
  memoryPresets: MemoryPreset[];
  /** Virtual device programs named by `#start=…#`, in source order. */
  devices: string[];
}
