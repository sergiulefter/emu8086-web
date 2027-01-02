/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * Multi-pass 8086 assembler for EMU8086/MASM-style source.
 *
 * Pipeline: lex + parse every line once into statements (the source text is
 * never modified) → iterate address-assignment passes until label values and
 * jump sizes are stable → final pass emits bytes, diagnostics and the
 * source map used by the debugger.
 */
import { MAX_EXE_IMAGE, type Relocation } from './exe';
import { lexLine, type Token } from './lexer';
import { parseMemoryPresets } from './memoryPresets';
import { preprocess, type IncludeFiles, type SourceLine } from './preprocess';
import { INCLUDE_FILES } from './includes';
import {
  ExprParser, lookupReg, parseOperand, splitOperands,
  type Expr, type MemOperand, type Operand, type RegOperand, type SymbolKindLookup,
} from './operand';
import {
  AsmError, type AssembleResult, type Diagnostic, type MemoryPreset, type OutputType, type SourceMapEntry, type SymbolInfo,
} from './types';

// ------------------------------------------------------------ statements

interface Stmt {
  line: number;
  /** Column of the mnemonic/directive token (for diagnostics). */
  col: number;
  op: string; // upper-case mnemonic or directive ('' for label-only lines)
  opTok?: Token;
  prefixes: number[];
  args: Token[][];
  endCol: number;
  /** Label defined at this statement (colon label or variable name). */
  label?: { name: string; col: number };
  /** Enclosing PROC type for RET → RETF. */
  procFar: boolean;
  /** Set when the statement comes from a macro call or an included file, with the expanded text. */
  from?: SourceLine['from'];
  src?: string;
  // pass state
  address: number;
  size: number;
  longJump: boolean;
  parsedOps?: Operand[];
  /** Index of the segment holding the statement. */
  seg: number;
  /** After the ENDS of that segment: placed there, but not counted in the size of a stack. */
  afterEnds: boolean;
}

interface Segment {
  /** Empty for the code before the first segment. */
  name: string;
  /** Position of offset 0 in the image (a multiple of 16). */
  base: number;
  /** End of the last byte, as an offset in the segment. */
  size: number;
  stack: boolean;
  /** Made by .DATA, .CODE or .STACK. */
  simplified: boolean;
  line: number;
  col: number;
}

interface Sym {
  name: string;
  kind: 'label' | 'var' | 'const' | 'proc' | 'segment';
  value: number;
  /** Segment of the address (index); undefined for plain numbers. */
  seg?: number;
  /** Set on a constant defined as a segment address. */
  para?: number;
  known: boolean;
  reloc: boolean;
  size: number;
  count: number;
  line: number;
  col: number;
  /** For `=` (redefinable) constants and EQU: the expression. */
  expr?: Expr;
  redefinable?: boolean;
  /** PROC FAR. */
  far?: boolean;
}

interface Val {
  v: number;
  known: boolean;
  reloc: boolean;
  /** Segment (index) when the value is an address. */
  seg?: number;
  /** Net number of segment addresses in the value: 1 needs a relocation, `data2 - data1` has 0. */
  para?: number;
}

const DATA_DIRECTIVES: Record<string, number> = { DB: 1, DW: 2, DD: 4, DQ: 8, DT: 10 };
const IGNORED_DIRECTIVES = new Set(['NAME', 'TITLE', 'PAGE', 'ASSUME', '.8086', '.186', 'SUBTTL', '.LIST', '.NOLIST']);
const SEGMENT_DIRECTIVES = new Set(['SEGMENT', 'ENDS', '.MODEL', '.DATA', '.CODE', '.STACK', '.STARTUP', '.EXIT']);
const SEGMENT_ATTRIBUTES = new Set(['BYTE', 'WORD', 'DWORD', 'PARA', 'PAGE', 'PUBLIC', 'PRIVATE', 'COMMON', 'STACK', 'MEMORY', 'USE16']);
/** .STACK without a size. */
const DEFAULT_STACK = 0x100;
const UNSUPPORTED_DIRECTIVES: Record<string, string> = {
  GROUP: 'GROUP is not supported',
  '.DATA?': '.DATA? is not supported; use .DATA',
  '.CONST': '.CONST is not supported; use .DATA',
  '.FARDATA': '.FARDATA is not supported; use .DATA',
  EXTRN: 'EXTRN/PUBLIC (multi-module programs) are not supported',
  PUBLIC: 'EXTRN/PUBLIC (multi-module programs) are not supported',
};

const JCC: Record<string, number> = {
  JO: 0x70, JNO: 0x71, JB: 0x72, JC: 0x72, JNAE: 0x72, JAE: 0x73, JNB: 0x73, JNC: 0x73,
  JE: 0x74, JZ: 0x74, JNE: 0x75, JNZ: 0x75, JBE: 0x76, JNA: 0x76, JA: 0x77, JNBE: 0x77,
  JS: 0x78, JNS: 0x79, JP: 0x7a, JPE: 0x7a, JNP: 0x7b, JPO: 0x7b, JL: 0x7c, JNGE: 0x7c,
  JGE: 0x7d, JNL: 0x7d, JLE: 0x7e, JNG: 0x7e, JG: 0x7f, JNLE: 0x7f,
};
const LOOPS: Record<string, number> = { LOOPNE: 0xe0, LOOPNZ: 0xe0, LOOPE: 0xe1, LOOPZ: 0xe1, LOOP: 0xe2, JCXZ: 0xe3 };
const ALU_OPS: Record<string, number> = { ADD: 0, OR: 1, ADC: 2, SBB: 3, AND: 4, SUB: 5, XOR: 6, CMP: 7 };
const SHIFT_OPS: Record<string, number> = { ROL: 0, ROR: 1, RCL: 2, RCR: 3, SHL: 4, SAL: 4, SHR: 5, SAR: 7 };
const GROUP3: Record<string, number> = { NOT: 2, NEG: 3, MUL: 4, IMUL: 5, DIV: 6, IDIV: 7 };
const NO_OPERAND: Record<string, number[]> = {
  AAA: [0x37], AAS: [0x3f], DAA: [0x27], DAS: [0x2f], CBW: [0x98], CWD: [0x99],
  CLC: [0xf8], STC: [0xf9], CMC: [0xf5], CLD: [0xfc], STD: [0xfd], CLI: [0xfa], STI: [0xfb],
  HLT: [0xf4], NOP: [0x90], WAIT: [0x9b], FWAIT: [0x9b], INTO: [0xce], IRET: [0xcf],
  LAHF: [0x9f], SAHF: [0x9e], PUSHF: [0x9c], POPF: [0x9d],
  MOVSB: [0xa4], MOVSW: [0xa5], CMPSB: [0xa6], CMPSW: [0xa7], STOSB: [0xaa], STOSW: [0xab],
  LODSB: [0xac], LODSW: [0xad], SCASB: [0xae], SCASW: [0xaf], XLATB: [0xd7],
  PUSHA: [0x60], POPA: [0x61],
};
const PREFIXES: Record<string, number> = { REP: 0xf3, REPE: 0xf3, REPZ: 0xf3, REPNE: 0xf2, REPNZ: 0xf2, LOCK: 0xf0 };
const STRING_OPS: Record<string, number> = { MOVS: 0xa4, CMPS: 0xa6, STOS: 0xaa, LODS: 0xac, SCAS: 0xae };
const OTHER_MNEMONICS = [
  'MOV', 'PUSH', 'POP', 'XCHG', 'TEST', 'LEA', 'LDS', 'LES', 'INC', 'DEC', 'JMP', 'CALL', 'RET', 'RETN', 'RETF',
  'INT', 'IN', 'OUT', 'AAM', 'AAD', 'XLAT', 'ESC',
];
export const MNEMONICS = new Set<string>([
  ...Object.keys(JCC), ...Object.keys(LOOPS), ...Object.keys(ALU_OPS), ...Object.keys(SHIFT_OPS),
  ...Object.keys(GROUP3), ...Object.keys(NO_OPERAND), ...Object.keys(PREFIXES), ...Object.keys(STRING_OPS),
  ...OTHER_MNEMONICS,
]);
export const DIRECTIVES = new Set<string>([
  'ORG', ...Object.keys(DATA_DIRECTIVES), 'EQU', 'PROC', 'ENDP', 'END', 'DUP', 'OFFSET', 'PTR', 'BYTE', 'WORD', 'DWORD',
  'SHORT', 'NEAR', 'FAR', '.RADIX', 'INCLUDE', 'MACRO', 'ENDM', 'LOCAL', ...IGNORED_DIRECTIVES, ...SEGMENT_DIRECTIVES, ...Object.keys(UNSUPPORTED_DIRECTIVES),
]);

// HIGH, LOW, LENGTH, SIZE, TYPE and MOD are not EMU8086 operators, so they are free names (`size = ($ - x1) / 2`)
const RESERVED = new Set<string>([...MNEMONICS, ...DIRECTIVES, 'SEG']);
RESERVED.delete('GROUP'); // a common name, and only a directive after another name
RESERVED.delete('WAIT'); // not an instruction in EMU8086 4.08, so it is a free name there; alone it still assembles as 9B here

export interface AssembleOptions {
  /** Upper bound on address-assignment passes. */
  maxPasses?: number;
  /** Files INCLUDE can open (lower-case names); defaults to the bundled emu8086.inc. */
  includes?: IncludeFiles;
}

export function assemble(source: string, options: AssembleOptions = {}): AssembleResult {
  return new Assembler(source, options.includes ?? INCLUDE_FILES).run(options.maxPasses ?? 40);
}

class Assembler {
  private readonly lines: SourceLine[];
  /** User source lines whose code comes from a macro call or an INCLUDE (diagnostics point at the whole line). */
  private readonly expanded: Map<number, { name: string; col: number; length: number }>;
  /** Origin and text of the line being parsed, copied into its statements. */
  private curFrom: SourceLine['from'];
  private curText = '';
  private readonly stmts: Stmt[] = [];
  private readonly syms = new Map<string, Sym>();
  private readonly textEqu = new Map<string, Token[]>();
  private readonly diags: Diagnostic[] = [];
  private readonly notes: string[] = [];
  private readonly memoryPresets: MemoryPreset[] = [];
  private memoryDirective: { line: number; col: number; length: number } | null = null;
  private outputType: OutputType | null = null;
  private outputTypeLine = 0;
  private sawOrg100 = false;
  private endLabel: { expr: Expr; line: number; col: number } | null = null;
  /** The first one holds what comes before the first SEGMENT; it is the only one in most COM programs. */
  private segs: Segment[] = [{ name: '', base: 0, size: 0, stack: false, simplified: false, line: 0, col: 0 }];
  private curSeg = 0;
  /** Name of the open SEGMENT, for ENDS. */
  private openSegment: string | null = null;
  private afterEnds = false;
  /** .MODEL TINY is a COM program, with or without ORG 100h. */
  private tiny = false;
  private model = false;
  /** Offset of the first statement. */
  private start = 0;
  private kind: OutputType = 'com';
  /** Segment names and SEG are numbers here; in a program with one segment they stand for CS. */
  private segmented = false;
  /** Positions, in the statement being encoded, of words holding a segment address (negative: from its end). */
  private relocAt: number[] = [];
  private final = false;
  private here = 0;
  private hereSeg = 0;
  private changed = false;
  private readonly symbolKinds: SymbolKindLookup = (name) => {
    const s = this.syms.get(name);
    if (!s) return undefined;
    if (s.kind === 'const' && s.expr) {
      // `alias EQU var` (MASM text equate of a variable) is a memory reference
      const size = this.aliasVarSize(s.expr, new Set([name]));
      if (size) return { kind: 'var', size };
    }
    return { kind: s.kind, size: s.size };
  };

  /** Element size if the expression refers to a variable with a net positive sign (not under OFFSET etc.). */
  private aliasVarSize(e: Expr, seen: Set<string>): number {
    let net = 0;
    let size = 0;
    const walk = (x: Expr, sign: number) => {
      switch (x.k) {
        case 'sym': {
          if (seen.has(x.name)) return;
          const s = this.syms.get(x.name);
          if (!s) return;
          let sz = s.kind === 'var' ? s.size || 1 : 0;
          if (!sz && s.kind === 'const' && s.expr) {
            seen.add(x.name);
            sz = this.aliasVarSize(s.expr, seen);
          }
          if (sz) {
            net += sign;
            if (!size && sign > 0) size = sz;
          }
          return;
        }
        case 'bin':
          if (x.op === '+' || x.op === '-') { walk(x.l, sign); walk(x.r, x.op === '-' ? -sign : sign); }
          return;
        case 'un':
          if (x.op === '-') walk(x.e, -sign);
          else if (x.op === '+') walk(x.e, sign);
          return;
        default:
          return;
      }
    };
    walk(e, 1);
    return net > 0 ? size : 0;
  }
  binf: Record<string, number> = {};
  private readonly devices: string[] = [];

  constructor(source: string, includes: IncludeFiles) {
    const pre = preprocess(source, includes);
    this.lines = pre.lines;
    this.expanded = pre.expandedLines;
    this.diags.push(...pre.diagnostics);
  }

  private error(e: unknown, fallbackLine: number, from?: SourceLine['from'], text?: string): void {
    // errors in code from a macro or an included file name it (and the expanded line, when known)
    const where = from ? ` [${from.kind === 'macro' ? 'in macro' : 'in file'} ${from.name}${text?.trim() ? `: ${text.trim()}` : ''}]` : '';
    if (e instanceof AsmError) {
      this.diags.push({ severity: 'error', message: e.message + where, line: e.line, col: e.col, length: e.length });
    } else {
      this.diags.push({ severity: 'error', message: String(e instanceof Error ? e.message : e) + where, line: fallbackLine, col: 1, length: 1 });
    }
  }

  private warn(message: string, line: number, col: number, length = 1): void {
    if (!this.diags.some((d) => d.line === line && d.message === message)) {
      this.diags.push({ severity: 'warning', message, line, col, length });
    }
  }

  // ------------------------------------------------------------ parsing
  private parseAll(): void {
    const procStack: { name: string; far: boolean; line: number; col: number }[] = [];
    let inComment: string | null = null;
    let radix = 10;
    for (let i = 0; i < this.lines.length; i++) {
      const src = this.lines[i];
      const lineNo = src.line;
      const text = src.text;
      this.curFrom = src.from;
      this.curText = text;
      if (inComment !== null) {
        if (text.includes(inComment)) inComment = null;
        continue;
      }
      const trimmed = text.trim();
      // COMMENT's body is arbitrary text, including invalid numbers in the
      // current radix. Consume its delimiter before lexing any of that text.
      const comment = /^COMMENT\s+(\S)(.*)$/i.exec(trimmed);
      if (comment) {
        if (!comment[2].includes(comment[1])) inComment = comment[1];
        continue;
      }
      if (trimmed.startsWith('#')) {
        try {
          this.parseHashDirective(trimmed, lineNo, text.indexOf('#') + 1);
        } catch (e) {
          this.error(e, lineNo);
        }
        continue;
      }
      try {
        // The selector is decimal even after `.RADIX 2` (EMU8086's own
        // example switches straight from base 2 to `.RADIX 16`).
        const isRadixLine = /^\s*\.RADIX\b/i.test(text);
        const { tokens } = lexLine(text, lineNo, isRadixLine ? 10 : radix);
        if (tokens.length === 0) continue;
        const toks = this.substituteTextEqu(tokens);
        if (toks.length >= 2 && toks[0].upper === 'COMMENT') {
          const delim = text.slice(toks[1].col - 1).trim()[0];
          const rest = text.slice(toks[1].col);
          if (!rest.includes(delim)) inComment = delim;
          continue;
        }
        if (toks[0].upper === '.RADIX') {
          const base = toks[1];
          if (toks.length !== 2 || base.kind !== 'num' || base.value < 2 || base.value > 16) {
            throw new AsmError('.RADIX needs one numeric base from 2 to 16', lineNo, base?.col ?? toks[0].col, base?.text.length ?? toks[0].text.length);
          }
          radix = base.value;
          continue;
        }
        const stop = this.parseStatement(toks, lineNo, text.length + 1, procStack);
        if (stop) break;
      } catch (e) {
        this.error(e, lineNo, src.from, text);
      }
    }
    for (const p of procStack) this.error(new AsmError(`no ENDP for: ${p.name}`, p.line, p.col, p.name.length), p.line);
  }

  private substituteTextEqu(tokens: Token[]): Token[] {
    if (this.textEqu.size === 0) return tokens;
    const out: Token[] = [];
    tokens.forEach((t, idx) => {
      const rep = t.kind === 'ident' && !(idx === 0 && tokens[1]?.upper === 'EQU') ? this.textEqu.get(t.upper) : undefined;
      if (rep) out.push(...rep.map((r) => ({ ...r, col: t.col })));
      else out.push(t);
    });
    return out;
  }

  private parseHashDirective(trimmed: string, line: number, col: number): void {
    const m = /^#\s*([A-Za-z_]+)\s*(?:=\s*([^#]*))?#?/.exec(trimmed);
    if (!m) throw new AsmError(`invalid # directive`, line, col, trimmed.length);
    const key = m[1].toUpperCase();
    if (key === 'MEM') {
      const mem = /^#\s*MEM\s*=([^#]*)#\s*(?:;.*)?$/i.exec(trimmed);
      if (!mem) throw new AsmError('#MEM: expected #MEM=address,bytes#', line, col, trimmed.length);
      const presets = parseMemoryPresets(mem[1], line, col + trimmed.indexOf('=') + 1);
      for (const preset of presets) this.memoryPresets.push(preset);
      this.memoryDirective ??= { line, col, length: trimmed.length };
      return;
    }
    const make = /^MAKE_(COM|BIN|BOOT|EXE)$/.exec(key);
    if (make) {
      if (this.outputType) throw new AsmError('output type is set here again!', line, col, trimmed.length);
      if (make[1] === 'EXE') this.outputType = 'exe';
      else this.outputType = make[1] === 'COM' ? 'com' : 'bin';
      this.outputTypeLine = line;
      if (make[1] === 'BOOT') {
        this.binf.LOAD_SEGMENT = 0; this.binf.LOAD_OFFSET = 0x7c00; this.binf.CS = 0; this.binf.IP = 0x7c00;
      }
      return;
    }
    const regKeys = ['LOAD_SEGMENT', 'LOAD_OFFSET', 'AX', 'BX', 'CX', 'DX', 'AL', 'AH', 'BL', 'BH', 'CL', 'CH', 'DL', 'DH',
      'CS', 'IP', 'DS', 'ES', 'SS', 'SP', 'SI', 'DI', 'BP'];
    if (regKeys.includes(key) && m[2] !== undefined) {
      const v = m[2].trim().replace(/h$/i, '');
      if (!/^[0-9a-f]+$/i.test(v)) throw new AsmError(`#${key}=...#: hexadecimal value expected`, line, col, trimmed.length);
      this.binf[key] = parseInt(v, 16) & 0xffff;
      return;
    }
    if (key === 'START') {
      // EMU8086 starts the device when the program is loaded, and ignores the line without its closing #
      const device = /^#[^=]*=([^#]*)#/.exec(trimmed)?.[1].trim();
      if (device === undefined) this.warn('#start=...#: the closing # is missing, so the line is ignored', line, col, trimmed.length);
      else if (device && !this.devices.includes(device)) this.devices.push(device);
      return;
    }
    if (key === 'FASM' || key === 'MASM') {
      this.warn(`#${m[1]}# is not supported by emu8086-web and is ignored`, line, col, trimmed.length);
      return;
    }
    throw new AsmError(`unknown # directive: #${m[1]}#`, line, col, trimmed.length);
  }

  private newStmt(line: number, col: number, op: string, endCol: number, procFar: boolean): Stmt {
    return {
      line, col, op, prefixes: [], args: [], endCol, procFar, address: 0, size: 0, longJump: false, seg: this.curSeg, afterEnds: this.afterEnds,
      ...(this.curFrom ? { from: this.curFrom, src: this.curText } : {}),
    };
  }

  /** Returns true when END was reached. */
  private parseStatement(
    toks: Token[], line: number, endCol: number,
    procStack: { name: string; far: boolean; line: number; col: number }[],
  ): boolean {
    let k = 0;
    const procFar = procStack.length > 0 && procStack[procStack.length - 1].far;
    // `label:`
    if (toks.length >= 2 && toks[0].kind === 'ident' && toks[1].kind === 'punct' && toks[1].text === ':' && !lookupReg(toks[0].upper)) {
      const name = toks[0];
      // EMU8086 takes instruction names as labels (its examples use `wait:`)
      if (!MNEMONICS.has(name.upper)) this.checkName(name, line);
      const st = this.newStmt(line, name.col, '', endCol, procFar);
      st.label = { name: name.upper, col: name.col };
      const nextIsData = toks[2] && DATA_DIRECTIVES[toks[2].upper] !== undefined;
      // `msg: db "Hello"` makes msg a label, not a variable: EMU8086's HelloWorld example loads the offset with
      // `mov dx, msg` (BA 02 01)
      this.defineSymbol(name, line, 'label', 0);
      k = 2;
      if (k >= toks.length) {
        this.stmts.push(st);
        return false;
      }
      if (nextIsData) {
        st.op = toks[2].upper;
        st.opTok = toks[2];
        st.col = toks[2].col;
        st.args = splitOperands(toks.slice(3));
        this.stmts.push(st);
        this.setVarCount(name.upper, st);
        return false;
      }
      this.stmts.push(st);
    }
    const first = toks[k];
    if (first.kind !== 'ident') throw new AsmError(`instruction or directive expected, found '${first.text}'`, line, first.col, first.text.length);

    // `name <directive> ...`
    const second = toks[k + 1];
    if (second && (second.kind === 'ident' || (second.kind === 'punct' && second.text === '='))) {
      const d = second.upper;
      if (DATA_DIRECTIVES[d] !== undefined && (!MNEMONICS.has(first.upper) || !RESERVED.has(first.upper))) {
        this.checkName(first, line);
        this.defineSymbol(first, line, 'var', DATA_DIRECTIVES[d]);
        const st = this.newStmt(line, second.col, d, endCol, procFar);
        st.opTok = second;
        st.label = { name: first.upper, col: first.col };
        st.args = splitOperands(toks.slice(k + 2));
        this.stmts.push(st);
        this.setVarCount(first.upper, st);
        return false;
      }
      if (d === 'EQU' || d === '=') {
        this.checkName(first, line);
        this.parseEqu(first, toks.slice(k + 2), line, endCol, d === '=');
        return false;
      }
      if (d === 'PROC') {
        this.checkName(first, line);
        const attr = toks[k + 2]?.upper;
        const far = attr === 'FAR';
        if (attr && attr !== 'FAR' && attr !== 'NEAR') throw new AsmError(`PROC type must be NEAR or FAR`, line, toks[k + 2].col, toks[k + 2].text.length);
        this.defineSymbol(first, line, 'proc', 0).far = far;
        const st = this.newStmt(line, first.col, '', endCol, far);
        st.label = { name: first.upper, col: first.col };
        this.stmts.push(st);
        procStack.push({ name: first.upper, far, line, col: first.col });
        return false;
      }
      if (d === 'LABEL' && !RESERVED.has(first.upper)) { // not `JMP label`: it is also a free name
        this.checkName(first, line);
        if (!toks[k + 2]) throw new AsmError(`LABEL needs a type, e.g. "${first.text} LABEL BYTE"`, line, second.col, second.text.length);
        // EMU8086 reads any type and ignores it: the name is a label, so MOV AX, name loads its offset
        this.defineSymbol(first, line, 'label', 0);
        const st = this.newStmt(line, first.col, '', endCol, procFar);
        st.label = { name: first.upper, col: first.col };
        this.stmts.push(st);
        return false;
      }
      if (d === 'ENDP') {
        const top = procStack.pop();
        if (!top) throw new AsmError(`ENDP without matching PROC: ${first.text}`, line, first.col, first.text.length);
        if (top.name !== first.upper) {
          procStack.push(top);
          throw new AsmError(`ENDP name '${first.text}' does not match PROC '${top.name}'`, line, first.col, first.text.length);
        }
        return false;
      }
      if (d === 'SEGMENT') {
        this.checkName(first, line);
        let stack = first.upper === 'STACK';
        for (const t of toks.slice(k + 2)) {
          if (t.kind === 'str') continue; // the class name
          if (!SEGMENT_ATTRIBUTES.has(t.upper)) throw new AsmError(`SEGMENT: unknown attribute '${t.text}'`, line, t.col, t.text.length);
          if (t.upper === 'STACK') stack = true;
        }
        this.startSegment(first, line, endCol, stack, false);
        this.openSegment = first.upper;
        return false;
      }
      if (d === 'ENDS') {
        if (this.openSegment !== first.upper) throw new AsmError(`mismatched: ${first.text} ENDS`, line, first.col, first.text.length);
        this.openSegment = null;
        this.afterEnds = true;
        return false;
      }
      if (UNSUPPORTED_DIRECTIVES[d] && !MNEMONICS.has(first.upper)) {
        throw new AsmError(UNSUPPORTED_DIRECTIVES[d], line, second.col, second.text.length);
      }
    }

    // Prefixes (REP MOVSB, LOCK ...)
    const prefixes: number[] = [];
    while (toks[k] && PREFIXES[toks[k].upper] !== undefined && toks[k + 1]) {
      prefixes.push(PREFIXES[toks[k].upper]);
      k++;
    }
    const opTok = toks[k];
    if (opTok.kind !== 'ident') throw new AsmError(`instruction expected, found '${opTok.text}'`, line, opTok.col, opTok.text.length);
    const op = opTok.upper;
    const rest = toks.slice(k + 1);

    if (op === 'END') {
      if (rest.length) {
        const p = new ExprParser(rest, line, endCol);
        this.endLabel = { expr: p.parse(), line, col: rest[0].col };
      }
      return true;
    }
    if (IGNORED_DIRECTIVES.has(op)) return false;
    if (SEGMENT_DIRECTIVES.has(op)) {
      this.parseSegmentDirective(opTok, rest, line, endCol, procFar);
      return false;
    }
    if (UNSUPPORTED_DIRECTIVES[op]) throw new AsmError(UNSUPPORTED_DIRECTIVES[op], line, opTok.col, opTok.text.length);
    if (op === 'ENDP' && rest.length === 0) {
      // EMU8086 accepts a bare ENDP: it closes the innermost PROC (its examples use it, nested PROCs included)
      if (!procStack.pop()) throw new AsmError('ENDP without matching PROC', line, opTok.col, opTok.text.length);
      return false;
    }
    if (op === 'LABEL') {
      if (k > 0 && rest.length) return false; // `name: LABEL BYTE`: the colon has made the label
      throw new AsmError('LABEL needs a name before it and a type after it (e.g. "buffer LABEL BYTE")', line, opTok.col, opTok.text.length);
    }
    if (op === 'PROC' || op === 'ENDP' || op === 'EQU') throw new AsmError(`${op} needs a name before it (e.g. "myproc ${op}")`, line, opTok.col, opTok.text.length);

    const isKnown = MNEMONICS.has(op) || op === 'ORG' || DATA_DIRECTIVES[op] !== undefined;
    if (!isKnown) {
      if (rest.length === 0 && /^[A-Z_.@?$][A-Z0-9_.@?$]*$/.test(op)) {
        throw new AsmError(`unknown instruction or directive '${opTok.text}' (labels must end with ':')`, line, opTok.col, opTok.text.length);
      }
      throw new AsmError(`unknown instruction or directive '${opTok.text}'`, line, opTok.col, opTok.text.length);
    }
    const st = this.newStmt(line, opTok.col, op, endCol, procFar);
    st.opTok = opTok;
    st.prefixes = prefixes;
    st.args = rest.length ? splitOperands(rest) : [];
    if (op === 'ORG') this.checkOrg(st);
    this.stmts.push(st);
    return false;
  }

  /** Opens a segment. What follows its ENDS, up to the next SEGMENT, still belongs to it, as in EMU8086. */
  private startSegment(name: Token, line: number, endCol: number, stack: boolean, simplified: boolean): void {
    const sym = this.defineSymbol(name, line, 'segment', 0);
    this.segs.push({ name: name.upper, base: 0, size: 0, stack, simplified, line, col: name.col });
    this.curSeg = this.segs.length - 1;
    this.afterEnds = false;
    sym.seg = this.curSeg;
    const st = this.newStmt(line, name.col, '=SEG', endCol, false);
    st.opTok = name;
    this.stmts.push(st);
  }

  private parseSegmentDirective(t: Token, rest: Token[], line: number, endCol: number, procFar: boolean): void {
    switch (t.upper) {
      case 'SEGMENT':
        throw new AsmError('SEGMENT needs a name before it (e.g. "data SEGMENT")', line, t.col, t.text.length);
      case 'ENDS':
        if (!this.openSegment || rest.length) throw new AsmError('ENDS without matching SEGMENT', line, t.col, t.text.length);
        this.openSegment = null;
        this.afterEnds = true;
        return;
      case '.MODEL':
        this.model = true;
        this.tiny = rest[0]?.upper === 'TINY';
        return;
      case '.DATA':
      case '.CODE':
      case '.STACK': {
        this.openSegment = null;
        const name = t.upper.slice(1);
        this.startSegment({ ...t, text: name, upper: name }, line, endCol, name === 'STACK', true);
        if (name !== 'STACK') return;
        break;
      }
      case '.STARTUP':
        this.defineSymbol({ ...t, text: 'STARTUP', upper: 'STARTUP' }, line, 'label', 0);
        break;
    }
    const st = this.newStmt(line, t.col, t.upper, endCol, procFar);
    st.opTok = t;
    if (t.upper === '.STACK') st.args = rest.length ? [rest] : [];
    if (t.upper === '.STARTUP') st.label = { name: 'STARTUP', col: t.col };
    this.stmts.push(st);
  }

  /** The kind of file, known once everything is parsed: it decides what segments mean. */
  private chooseOutput(): void {
    const many = this.segs.length > 1;
    const simplified = this.segs.some((s) => s.simplified);
    this.kind = this.outputType ?? (this.sawOrg100 || this.tiny ? 'com' : this.model || simplified || (many && this.endLabel) ? 'exe' : 'bin');
    if (this.kind === 'com' && (simplified || this.tiny)) this.start = 0x100;
    this.segmented = this.kind === 'exe' || (this.kind === 'bin' && many);
    if (this.outputType === 'exe' && this.sawOrg100) {
      this.diags.push({ severity: 'error', message: 'EXE file not built: ORG 100h is for COM programs, remove it', line: this.outputTypeLine, col: 1, length: 1 });
    }
    if (!many) return;
    if (this.kind === 'bin' && !this.outputType) {
      this.warn('there is no END with a start label, so this is a BIN program (EMU8086 does the same); write END start, with the name of your first label, to build an EXE program',
        this.segs[1].line, this.segs[1].col, this.segs[1].name.length);
    }
    if (this.kind !== 'com') return;
    if (!simplified) {
      const second = this.segs[2];
      if (second) {
        this.diags.push({
          severity: 'error', message: 'a COM program has one segment: move this into the first one, or remove ORG 100h to build an EXE program',
          line: second.line, col: second.col, length: second.name.length,
        });
      }
      return;
    }
    // .DATA, .CODE and .STACK in a COM program, as EMU8086 does it: .CODE is a label, .DATA a jump to it over the
    // variables, .STACK nothing
    for (const st of this.stmts) {
      st.seg = 0;
      if (st.op === '.STACK') st.op = '';
      if (st.op !== '=SEG') continue;
      const name = st.opTok!.upper;
      st.op = '';
      if (name === 'CODE') st.label = { name, col: st.col };
      else if (name === 'DATA' && this.syms.has('CODE')) {
        st.op = 'JMP';
        st.args = [[{ ...st.opTok!, kind: 'ident', text: 'CODE', upper: 'CODE' }]];
      }
    }
    this.segs.length = 1;
    for (const s of [...this.syms.values()]) {
      if (s.kind === 'segment' && s.name === 'CODE') Object.assign(s, { kind: 'label', reloc: true });
      else if (s.kind === 'segment') this.syms.delete(s.name);
      if (s.seg !== undefined) s.seg = 0;
    }
  }

  private checkOrg(st: Stmt): void {
    if (st.args.length !== 1 || st.args[0].length === 0) throw new AsmError('ORG needs one address operand (e.g. ORG 100h)', st.line, st.col, 3);
    const p = new ExprParser(st.args[0], st.line, st.endCol);
    const e = p.parse();
    if (e.k === 'num' && e.v === 0x100) this.sawOrg100 = true;
  }

  private checkName(t: Token, line: number): void {
    if (RESERVED.has(t.upper) || lookupReg(t.upper)) {
      throw new AsmError(`'${t.text}' is a reserved word and cannot be used as a name`, line, t.col, t.text.length);
    }
    if (/^[0-9]/.test(t.text)) throw new AsmError(`names cannot start with a digit: '${t.text}'`, line, t.col, t.text.length);
  }

  private defineSymbol(t: Token, line: number, kind: Sym['kind'], size: number): Sym {
    const existing = this.syms.get(t.upper);
    if (existing) throw new AsmError(`duplicate declaration of: ${t.text} (first declared on line ${existing.line})`, line, t.col, t.text.length);
    const s: Sym = { name: t.upper, kind, value: 0, known: false, reloc: kind !== 'const' && kind !== 'segment', size, count: 1, line, col: t.col };
    if (kind !== 'const') s.seg = this.curSeg;
    this.syms.set(t.upper, s);
    return s;
  }

  private setVarCount(name: string, st: Stmt): void {
    const s = this.syms.get(name);
    if (!s) return;
    // Element count = number of top-level items (DUP counts are resolved during passes).
    s.count = 0;
    (st as Stmt & { varName?: string }).varName = name;
  }

  private parseEqu(name: Token, rhs: Token[], line: number, endCol: number, redefinable: boolean): void {
    if (rhs.length === 0) throw new AsmError(`${redefinable ? '=' : 'EQU'} needs a value`, line, name.col, name.text.length);
    let expr: Expr | null = null;
    try {
      const p = new ExprParser(rhs, line, endCol);
      expr = p.parse();
      if (!p.atEnd()) expr = null;
      if (expr && containsRegOrMem(expr)) expr = null;
    } catch {
      expr = null;
    }
    if (expr && expr.k === 'str' && expr.chars.length > 2) expr = null; // a string equate is text
    if (!expr) {
      if (redefinable) throw new AsmError(`'=' needs a numeric expression`, line, rhs[0].col, rhs[0].text.length);
      this.textEqu.set(name.upper, rhs);
      return;
    }
    const existing = this.syms.get(name.upper);
    if (existing) {
      if (!(redefinable && existing.redefinable)) {
        throw new AsmError(`duplicate declaration of: ${name.text} (first declared on line ${existing.line})`, line, name.col, name.text.length);
      }
    }
    // Constants are evaluated in source order during passes via a pseudo-statement.
    const sym: Sym = existing ?? { name: name.upper, kind: 'const', value: 0, known: false, reloc: false, size: 0, count: 1, line, col: name.col, redefinable };
    if (!redefinable) sym.expr = expr;
    this.syms.set(name.upper, sym);
    const st = this.newStmt(line, name.col, '=CONST', endCol, false);
    st.label = { name: name.upper, col: name.col };
    (st as Stmt & { constExpr?: Expr }).constExpr = expr;
    this.stmts.push(st);
  }

  // --------------------------------------------------------- evaluation
  private evaluate(e: Expr, line: number): Val {
    switch (e.k) {
      case 'num': return { v: e.v, known: true, reloc: false };
      case 'str': {
        if (e.chars.length === 0) throw new AsmError('empty character constant', line, e.col);
        if (e.chars.length > 2) throw new AsmError(`string '${String.fromCharCode(...e.chars)}' is too long for a numeric value (max 2 characters)`, line, e.col, e.chars.length + 2);
        const v = e.chars.length === 1 ? e.chars[0] : (e.chars[0] << 8) | e.chars[1];
        return { v, known: true, reloc: false };
      }
      case 'here': return { v: this.here, known: true, reloc: true, seg: this.hereSeg };
      case 'undef': return { v: 0, known: true, reloc: false };
      case 'sym': {
        // EMU8086 reads `$3` as `$ + 3` (its tutorial: "jmp $3+2 ; skip over next 3 bytes + itself")
        const dollar = /^\$(\d+)$/.exec(e.name);
        if (dollar && !this.syms.has(e.name)) return { v: this.here + parseInt(dollar[1], 10), known: true, reloc: false };
        const simplified = /^@(DATA|CODE)$/.exec(e.name)?.[1];
        const s = this.syms.get(e.name) ?? (simplified && this.segmented ? this.syms.get(simplified) : undefined);
        if (!s) {
          if (this.final) {
            if (simplified) {
              throw new AsmError(this.segmented ? `${e.name}: there is no .${simplified} segment`
                : `${e.name} is supported only as the source of MOV here, e.g. MOV AX, ${e.name} (COM programs have a single segment; use CS)`, line, e.col, e.len);
            }
            const hexHint = /^[A-F][0-9A-F_]*H$/.test(e.name)
              ? `; hexadecimal numbers must start with a digit: write 0${e.name.slice(0, -1)}h`
              : '';
            throw new AsmError(`undefined symbol '${e.name}'${hexHint}`, line, e.col, e.len);
          }
          return { v: 0, known: false, reloc: false };
        }
        if (!s.known && this.final) throw new AsmError(`symbol '${e.name}' has no value here (forward reference to a constant)`, line, e.col, e.len);
        if (s.kind === 'segment') {
          if (this.final && !this.segmented) {
            throw new AsmError(`the address of segment '${s.name}' is not known in a COM program; use CS`, line, e.col, e.len);
          }
          return { v: s.value, known: s.known, reloc: false, para: 1 };
        }
        return { v: s.value, known: s.known, reloc: s.reloc, seg: s.seg, para: s.para };
      }
      case 'reg': throw new AsmError(`register ${e.reg.name} is not allowed in this expression`, line, e.col, e.reg.name.length);
      case 'mem': throw new AsmError('memory reference is not allowed in this expression', line, e.col);
      case 'seg': throw new AsmError('segment override is not allowed in this expression', line, e.col);
      case 'dup': throw new AsmError('DUP is only allowed in DB/DW/DD/DQ/DT', line, e.col);
      case 'un': {
        if (e.op === 'SEG' && this.segmented) {
          const a = this.evaluate(stripBrackets(e.e), line);
          if (a.para) return a; // SEG of a segment
          if (a.seg === undefined) {
            if (this.final) throw new AsmError('SEG needs a variable, a label or a segment', line, e.col, 3);
            return { v: 0, known: false, reloc: false, para: 1 };
          }
          return { v: this.segs[a.seg].base / 16, known: a.known, reloc: false, para: 1 };
        }
        if (e.op === 'SEG') throw new AsmError('SEG is supported only as the source of MOV, e.g. MOV AX, SEG name (COM programs have a single segment; use CS)', line, e.col, 3);
        // OFFSET b1[2] is the address of b1 + 2, as in EMU8086
        const a = this.evaluate(e.op === 'OFFSET' ? stripBrackets(e.e) : e.e, line);
        let v = a.v;
        switch (e.op) {
          case '-': v = -a.v; break;
          case '+': break;
          case 'NOT': v = ~a.v; break; // the ~ operator
          case 'OFFSET': break;
        }
        if (a.para && e.op === 'NOT') throw new AsmError('a segment address can only be added to or subtracted from', line, e.col);
        return {
          v, known: a.known, reloc: e.op === 'OFFSET' ? a.reloc : a.reloc && (e.op === '+'),
          ...(e.op === '-' ? { para: -(a.para ?? 0) } : { seg: a.seg, para: a.para }),
        };
      }
      case 'bin': {
        const a = this.evaluate(e.l, line);
        const b = this.evaluate(e.r, line);
        let v: number;
        switch (e.op) {
          case '+': v = a.v + b.v; break;
          case '-': v = a.v - b.v; break;
          case '*': v = a.v * b.v; break;
          case '/':
            if (b.known && b.v === 0) {
              if (this.final) throw new AsmError('division by zero in expression', line, e.col);
              v = 0;
            } else v = Math.trunc(a.v / (b.v || 1));
            break;
          case '%':
            if (b.known && b.v === 0) {
              if (this.final) throw new AsmError('division by zero in expression', line, e.col);
              v = 0;
            } else v = a.v % (b.v || 1);
            break;
          case 'AND': v = a.v & b.v; break; // the & operator
          case 'OR': v = a.v | b.v; break; // the | operator
          case '^': v = a.v ^ b.v; break;
          case '<<':
          case '>>':
            if (b.known && (b.v < 0 || b.v > 31)) {
              if (this.final) throw new AsmError(`shift count ${b.v} is out of range (0..31)`, line, e.col, 2);
              v = 0;
            } else {
              // not JavaScript's 32-bit shift: bits past the operand size must reach the range checks (1 << 16)
              v = e.op === '<<' ? a.v * 2 ** b.v : Math.floor(a.v / 2 ** b.v);
            }
            break;
          default: throw new AsmError(`unsupported operator ${e.op}`, line, e.col);
        }
        // label - label is an absolute distance; label + n stays relocatable
        const reloc = e.op === '-' ? a.reloc !== b.reloc : e.op === '+' ? a.reloc || b.reloc : a.reloc || b.reloc;
        if ((a.para || b.para) && e.op !== '+' && e.op !== '-') {
          throw new AsmError('a segment address can only be added to or subtracted from', line, e.col);
        }
        return {
          v, known: a.known && b.known, reloc,
          ...(reloc && (e.op === '+' || e.op === '-') ? { seg: a.seg ?? b.seg } : {}),
          para: (a.para ?? 0) + (e.op === '-' ? -1 : 1) * (b.para ?? 0),
        };
      }
    }
  }

  // ------------------------------------------------------------- passes
  run(maxPasses: number): AssembleResult {
    this.parseAll();
    this.chooseOutput();
    const parseErrors = this.diags.some((d) => d.severity === 'error');
    let origin = -1;
    let pass = 0;
    // Address-assignment passes.
    for (; pass < maxPasses; pass++) {
      this.changed = false;
      this.runPass();
      if (!this.changed && pass > 0) break;
    }
    if (pass >= maxPasses) {
      this.diags.push({ severity: 'error', message: `addresses did not stabilise after ${maxPasses} passes`, line: 1, col: 1, length: 1 });
    }
    // Final emission pass.
    this.final = true;
    const image = new Map<number, number>();
    const sourceMap: SourceMapEntry[] = [];
    const relocations: Relocation[] = [];
    this.runPass((st, bytes) => {
      if (bytes.length === 0) return;
      const { base } = this.segs[st.seg];
      if (origin < 0) origin = st.address;
      if (base + st.address + bytes.length > MAX_EXE_IMAGE) throw new AsmError('the program does not fit in memory', st.line, st.col);
      for (let i = 0; i < bytes.length; i++) {
        const a = st.address + i;
        if (a > 0xffff) {
          throw new AsmError('code/data exceeds the 64 KB segment', st.line, st.col);
        }
        if (image.has(base + a)) throw new AsmError(`overlapping output at offset ${a.toString(16).toUpperCase()}h (check ORG)`, st.line, st.col);
        image.set(base + a, bytes[i]);
      }
      for (const at of this.relocAt) relocations.push({ segment: base / 16, offset: st.address + (at < 0 ? bytes.length + at : at) });
      sourceMap.push({ line: st.line, address: st.address, segment: base / 16, length: bytes.length, isData: DATA_DIRECTIVES[st.op] !== undefined || st.op === '.STACK' });
    });

    const outputType = this.kind;
    if (outputType === 'com' && this.memoryDirective) {
      this.diags.push({ severity: 'error', message: '#MEM is supported only for BIN/boot programs; use #make_bin#', ...this.memoryDirective });
    }
    if (this.outputType === 'com' && !this.sawOrg100 && !this.tiny) {
      this.diags.push({ severity: 'error', message: 'COM file not built, aborted - ORG 100h not found!', line: this.outputTypeLine || 1, col: 1, length: 1 });
    }
    let start = Infinity;
    let end = -1;
    for (const a of image.keys()) {
      if (a < start) start = a;
      if (a + 1 > end) end = a + 1;
    }
    if (end < 0) {
      start = outputType === 'com' ? 0x100 : 0;
      end = start;
    }
    if (outputType === 'com' && start < 0x100) {
      const st = sourceMap.find((m) => m.address < 0x100);
      this.diags.push({ severity: 'error', message: 'code or data placed before ORG 100h (offset < 100h) cannot be part of a COM file', line: st?.line ?? 1, col: 1, length: 1 });
    }
    const imgOrigin = outputType === 'com' ? 0x100 : outputType === 'exe' ? 0 : start;
    const bytes = new Uint8Array(Math.max(0, end - imgOrigin));
    for (const [a, v] of image) if (a >= imgOrigin) bytes[a - imgOrigin] = v;

    let entry = imgOrigin;
    let entrySeg = 0;
    if (outputType === 'exe') {
      // without END label: .STARTUP, or the start of CODE
      const first = this.syms.get('STARTUP') ?? this.syms.get('CODE');
      if (first?.seg !== undefined) entrySeg = first.seg;
      entry = first?.kind === 'label' ? first.value : 0;
    }
    if (this.endLabel) {
      try {
        const v = this.evaluate(this.endLabel.expr, this.endLabel.line);
        entry = v.v & 0xffff;
        if (outputType === 'exe') {
          if (v.seg === undefined || v.para) throw new AsmError('wrong entry point! END needs the label of the first instruction', this.endLabel.line, this.endLabel.col);
          entrySeg = v.seg;
        }
        // .DATA before .CODE starts the program with a jump to CODE
        const code = this.syms.get('CODE');
        const jumped = code?.kind === 'label' && code.value === entry && sourceMap[0]?.line !== code.line;
        if (outputType === 'com' && jumped) entry = 0x100;
        if (outputType === 'com' && entry !== 0x100) {
          throw new AsmError('wrong entry point! COM programs must start at offset 100h (END label must be the first instruction)', this.endLabel.line, this.endLabel.col);
        }
      } catch (e) {
        this.error(e, this.endLabel.line);
      }
    }
    if (outputType === 'bin' && this.binf.IP !== undefined) entry = this.binf.IP;
    const symbols: SymbolInfo[] = [...this.syms.values()].map((s) => ({
      name: s.name, kind: s.kind, value: s.value & 0xffff, size: s.size, count: s.count, line: s.line,
      segment: s.seg !== undefined ? this.segs[s.seg].base / 16 : 0,
      segmentName: s.seg !== undefined && s.kind !== 'segment' ? this.segs[s.seg].name : '',
    }));
    const stack = this.segs.find((s) => s.stack);
    const para = (s: Segment | undefined) => (s ? s.base / 16 : 0);
    // columns of code expanded from a macro or an included file do not exist in the user's line: mark the call
    for (const d of this.diags) {
      const x = this.expanded.get(d.line);
      if (x) { d.col = x.col; d.length = x.length; }
    }
    this.diags.sort((a, b) => a.line - b.line || a.col - b.col);
    const ok = !parseErrors && !this.diags.some((d) => d.severity === 'error');
    return {
      ok,
      diagnostics: this.diags,
      outputType,
      origin: imgOrigin,
      bytes,
      ...(outputType === 'exe'
        ? { exe: { cs: para(this.segs[entrySeg]), ip: entry, ss: para(stack), sp: (stack?.size ?? 0) & 0xffff, relocations } }
        : {}),
      entry,
      sourceMap,
      symbols,
      notes: this.notes,
      binf: this.binf,
      devices: this.devices,
      memoryPresets: this.memoryPresets,
    } as AssembleResult;
  }

  private runPass(emit?: (st: Stmt, bytes: number[]) => void): void {
    let lc = this.start;
    /** End of the image so far. */
    let end = 0;
    for (const s of this.segs) s.size = 0;
    for (const st of this.stmts) {
      if (st.op === '=SEG') {
        const seg = this.segs[st.seg];
        const s = this.syms.get(seg.name)!;
        if (this.segmented) {
          lc = 0;
          seg.base = Math.ceil(end / 16) * 16; // the next paragraph, whatever alignment is written
        }
        if (s.value !== seg.base / 16 || !s.known) {
          s.value = seg.base / 16;
          s.known = true;
          this.changed = true;
        }
        continue;
      }
      st.address = lc;
      this.here = lc;
      this.hereSeg = st.seg;
      if (st.label && st.op !== '=CONST') {
        const s = this.syms.get(st.label.name);
        if (s && (s.value !== lc || !s.known)) {
          s.value = lc;
          s.known = true;
          this.changed = true;
        }
      }
      try {
        if (st.op === '=CONST') {
          const s = this.syms.get(st.label!.name)!;
          const cst = st as Stmt & { constExpr: Expr; prevValue?: number; prevKnown?: boolean };
          const v = this.evaluate(cst.constExpr, st.line);
          // compare with this statement's value in the previous pass ('=' may redefine the symbol later)
          if (cst.prevValue !== v.v || cst.prevKnown !== v.known) this.changed = true;
          cst.prevValue = v.v;
          cst.prevKnown = v.known;
          s.value = v.v;
          s.known = v.known;
          s.reloc = v.reloc;
          s.seg = v.seg;
          s.para = v.para;
          continue;
        }
        if (st.op === 'ORG') {
          const v = this.evaluate(new ExprParser(st.args[0], st.line, st.endCol).parse(), st.line);
          if (!v.known) throw new AsmError('ORG address must be known (no forward references)', st.line, st.col, 3);
          if (v.v < 0 || v.v > 0xffff) throw new AsmError('ORG address out of range', st.line, st.col, 3);
          lc = v.v;
          continue;
        }
        if (st.op === '') continue;
        this.relocAt = [];
        const bytes = this.encode(st);
        if (bytes.length !== st.size) {
          st.size = bytes.length;
          this.changed = true;
        }
        if (emit) emit(st, bytes);
        lc += bytes.length;
        if (bytes.length) {
          const seg = this.segs[st.seg];
          if (!st.afterEnds) seg.size = Math.max(seg.size, lc);
          end = Math.max(end, seg.base + lc);
        }
      } catch (e) {
        if (this.final) this.error(e, st.line, st.from, st.src);
        else if (e instanceof AsmError && !/undefined symbol|has no value/.test(e.message)) {
          // Structural errors do not depend on pass; report them once in the final pass.
        }
        lc += st.size;
      }
    }
  }

  // ------------------------------------------------------------ encoding
  private operands(st: Stmt): Operand[] {
    if (!st.parsedOps) {
      st.parsedOps = st.args.map((a, i) => {
        if (a.length === 0) {
          const at = i === 0 ? st.endCol : st.args[i - 1][st.args[i - 1].length - 1]?.col ?? st.endCol;
          throw new AsmError(`missing operand ${i + 1} for ${st.op}`, st.line, at, 1);
        }
        // `jne done:` jumps to done, as in EMU8086's mouse2 example
        const jump = JCC[st.op] !== undefined || LOOPS[st.op] !== undefined || st.op === 'JMP' || st.op === 'CALL';
        const name = a[a.length - 2];
        if (jump && a[a.length - 1].text === ':' && name?.kind === 'ident' && !lookupReg(name.upper)) a = a.slice(0, -1);
        return parseOperand(a, st.line, st.endCol, this.symbolKinds);
      });
    }
    return st.parsedOps;
  }

  private val(e: Expr, line: number): Val {
    return this.evaluate(e, line);
  }

  private expectCount(st: Stmt, ops: Operand[], n: number | number[]): void {
    const allowed = Array.isArray(n) ? n : [n];
    if (!allowed.includes(ops.length)) {
      const want = allowed.map((x) => (x === 0 ? 'no operands' : `${x} operand${x > 1 ? 's' : ''}`)).join(' or ');
      throw new AsmError(`wrong parameters: ${st.op} takes ${want}`, st.line, st.col, st.op.length);
    }
  }

  private imm(st: Stmt, o: Operand, size: 1 | 2): number {
    if (o.kind !== 'imm') throw new AsmError('immediate value expected', st.line, o.col);
    const v = this.val(o.expr, st.line);
    if (v.para) {
      if (v.para !== 1) throw new AsmError('a segment address can be used only once in an expression', st.line, o.col);
      if (size === 1) throw new AsmError('operands do not match: a segment address has 16 bits', st.line, o.col);
      this.relocAt = [-2]; // immediates are the last bytes of an instruction
    }
    if (this.final && v.known) {
      if (size === 1 && (v.v < -128 || v.v > 255)) {
        throw new AsmError(`operands do not match: second operand is over 8 bits (value ${v.v})`, st.line, o.col, 1);
      }
      if (size === 2 && (v.v < -32768 || v.v > 0xffff)) {
        throw new AsmError(`value ${v.v} does not fit in 16 bits`, st.line, o.col, 1);
      }
    }
    return v.v & (size === 1 ? 0xff : 0xffff);
  }

  /** The offset part of a memory operand or a jump. */
  private offset(st: Stmt, e: Expr): Val {
    const v = this.val(e, st.line);
    if (v.para) throw new AsmError('a segment address cannot be used as an offset; load it into a register (MOV AX, segment)', st.line, e.col);
    return v;
  }

  /** ModR/M + displacement bytes (segment prefix handled by caller). */
  private modrm(st: Stmt, regField: number, o: RegOperand | MemOperand): number[] {
    if (o.kind === 'reg') return [0xc0 | (regField << 3) | o.reg.code];
    const r = regField << 3;
    if (o.base < 0 && o.index < 0) {
      const d = o.disp ? this.offset(st, o.disp).v & 0xffff : 0;
      return [r | 6, d & 0xff, d >> 8];
    }
    const rmTable: Record<string, number> = { '3,6': 0, '3,7': 1, '5,6': 2, '5,7': 3, '-1,6': 4, '-1,7': 5, '5,-1': 6, '3,-1': 7 };
    const rm = rmTable[`${o.base},${o.index}`];
    if (!o.disp) {
      if (rm === 6) return [0x40 | r | rm, 0]; // [BP] needs disp8 = 0
      return [r | rm];
    }
    const v = this.offset(st, o.disp);
    const d = v.v & 0xffff;
    // EMU8086 shortens the offset of a variable as any number: c[SI] with c at 0 is 8A 1C
    if (v.known && v.v === 0 && rm !== 6) return [r | rm];
    if (v.known && v.v >= -128 && v.v <= 127) return [0x40 | r | rm, v.v & 0xff];
    return [0x80 | r | rm, d & 0xff, d >> 8];
  }

  private segPrefix(o: Operand): number[] {
    return o.kind === 'mem' && o.seg >= 0 ? [0x26 | (o.seg << 3)] : [];
  }

  private memSize(st: Stmt, m: MemOperand, other?: Operand): 1 | 2 {
    const otherSize = other && other.kind === 'reg' ? other.reg.size : 0;
    // A DD variable (also DQ and DT) with a 16-bit register is a word access: EMU8086's own example loads DX:AX with
    // `mov ax, binn` / `mov dx, [binn+2]`
    if (m.size >= 4 && !m.explicitSize && otherSize === 2) return 2;
    if (m.size > 4) throw new AsmError('a DQ or DT variable needs WORD PTR or BYTE PTR here', st.line, m.col);
    if (m.size === 4) throw new AsmError('DWORD operands are only valid for far JMP/CALL', st.line, m.col);
    if (m.size && otherSize && m.size !== otherSize) {
      const which = m.explicitSize ? 'the PTR size' : 'the variable size';
      throw new AsmError(`operands do not match: ${which} (${m.size === 1 ? 'byte' : 'word'}) differs from register ${other!.kind === 'reg' ? other!.reg.name : ''} (${otherSize === 1 ? 'byte' : 'word'})`, st.line, m.col);
    }
    const size = (m.size || otherSize) as 0 | 1 | 2;
    if (size) return size;
    // No PTR, variable or register size: EMU8086 4.08 picks a byte when the immediate fits in -128..255
    // (MOV [BX], 5 / ADD [SI], -5), a word otherwise (MOV [BX], 300), and a byte with no immediate
    // (INC [BX], SHL [BX], 1, MUL [BX]), as its listings show. emu8086.inc relies on it (MOV [DI], 0).
    if (other?.kind === 'imm') {
      const v = this.val(other.expr, st.line);
      return !v.para && v.known && v.v >= -128 && v.v <= 255 ? 1 : 2;
    }
    return 1;
  }

  private regOrMem(st: Stmt, o: Operand, what: string): asserts o is RegOperand | MemOperand {
    if (o.kind !== 'reg' && o.kind !== 'mem') throw new AsmError(`${what}: register or memory operand expected`, st.line, o.col);
  }

  private encode(st: Stmt): number[] {
    const op = st.op;
    if (DATA_DIRECTIVES[op] !== undefined) return this.encodeData(st, DATA_DIRECTIVES[op]);
    switch (op) {
      case '.STACK': {
        if (!st.args.length) return new Array<number>(DEFAULT_STACK).fill(0x54);
        const n = this.val(new ExprParser(st.args[0], st.line, st.endCol).parse(), st.line);
        if (!n.known || n.v < 0 || n.v > 0x10000) throw new AsmError('.STACK needs a size from 0 to 10000h', st.line, st.col, 6);
        return new Array<number>(n.v).fill(0x54);
      }
      case '.EXIT': return [0xb8, 0x00, 0x4c, 0xcd, 0x21]; // MOV AX, 4C00h / INT 21h
      case '.STARTUP': {
        const data = this.segmented ? this.syms.get('DATA') : undefined;
        if (data?.kind !== 'segment') return [];
        this.relocAt = [1];
        return [0xba, ...le16(data.value), 0x8e, 0xda]; // MOV DX, @data / MOV DS, DX
      }
    }
    const pre = st.prefixes;
    const body = this.encodeInstruction(st);
    return pre.length ? [...pre, ...body] : body;
  }

  private encodeData(st: Stmt, size: number): number[] {
    const out: number[] = [];
    let count = 0;
    if (size > 4) this.warn(`${st.op} is accepted here, but EMU8086 4.08 does not have it`, st.line, st.col, st.op.length);
    const emitValue = (e: Expr, toks: Token[]) => {
      if (size > 4 && e.k !== 'str') {
        const wide = this.wideLiteral(st, toks, size);
        if (wide) {
          out.push(...wide);
          count++;
          return;
        }
      }
      if (e.k === 'str' && (size === 1 || e.chars.length > 2)) {
        if (size !== 1) throw new AsmError(`${st.op} cannot be used to declare strings (use DB)`, st.line, e.col);
        out.push(...e.chars);
        count += e.chars.length;
        return;
      }
      const v = this.val(e, st.line);
      if (this.final && v.known) {
        if (size === 1 && (v.v < -128 || v.v > 255)) throw new AsmError(`value ${v.v} does not fit in a byte (DB)`, st.line, toks[0]?.col ?? e.col);
        if (size === 2 && (v.v < -32768 || v.v > 0xffff)) throw new AsmError(`value ${v.v} does not fit in a word (DW)`, st.line, toks[0]?.col ?? e.col);
      }
      if (v.para) {
        if (v.para !== 1) throw new AsmError('a segment address can be used only once in an expression', st.line, e.col);
        if (size === 1) throw new AsmError('a segment address does not fit in a byte (DB)', st.line, e.col);
        this.relocAt.push(out.length);
      }
      if (size === 4 && this.segmented && v.seg !== undefined && !v.para) {
        // DD label is a far pointer; EMU8086 leaves the segment word 0
        this.relocAt.push(out.length + 2);
        out.push(...le16(v.v), ...le16(this.segs[v.seg].base / 16));
      } else if (size > 4) out.push(...littleEndian(BigInt(v.v), size));
      else for (let i = 0; i < size; i++) out.push((v.v >> (8 * i)) & 0xff);
      count++;
    };
    const items = (groups: Token[][], depth: number) => {
      // EMU8086 ignores a comma at the end of a DB or DW list. After DD it stores an extra zero; that stays an error.
      if (size < 4 && groups.length > 1 && groups[groups.length - 1].length === 0) groups = groups.slice(0, -1);
      for (const g of groups) {
        if (g.length === 0) throw new AsmError(`missing value in ${st.op} list`, st.line, st.col);
        const dupIdx = g.findIndex((t) => t.upper === 'DUP');
        if (dupIdx >= 0) {
          const countExpr = new ExprParser(g.slice(0, dupIdx), st.line, st.endCol).parse();
          if (depth > 0) {
            // EMU8086 4.08 does not nest DUP: an inner `n DUP(...)` stores just n
            // (2 DUP(1, 2 DUP(7)) is 01 02 01 02)
            emitValue(countExpr, g);
            continue;
          }
          const n = this.val(countExpr, st.line);
          if (!n.known) throw new AsmError('DUP count must be a known constant', st.line, g[0].col);
          if (n.v < 0 || n.v > 0x10000) throw new AsmError('DUP count out of range', st.line, g[0].col);
          const open = g[dupIdx + 1];
          const close = g[g.length - 1];
          if (!open || open.text !== '(' || close.text !== ')') throw new AsmError('DUP needs parentheses: n DUP(value)', st.line, g[dupIdx].col, 3);
          const inner = splitOperands(g.slice(dupIdx + 2, g.length - 1));
          const before = count;
          const startLen = out.length;
          const startRelocs = this.relocAt.length;
          items(inner, depth + 1);
          const relocs = this.relocAt.slice(startRelocs);
          const chunk = out.slice(startLen);
          const chunkCount = count - before;
          if (startLen + chunk.length * n.v > 0x10000) {
            throw new AsmError('DUP data exceeds the 64 KB segment', st.line, g[0].col, g[dupIdx].col - g[0].col + 3);
          }
          for (let i = 1; i < n.v; i++) {
            for (const at of relocs) this.relocAt.push(at + chunk.length * i);
            out.push(...chunk);
            count += chunkCount;
          }
          if (n.v === 0) {
            out.length = startLen;
            this.relocAt.length = startRelocs;
            count = before;
          }
          continue;
        }
        const p = new ExprParser(g, st.line, st.endCol);
        const e = p.parse();
        if (!p.atEnd()) {
          const t = p.peek()!;
          if (size >= 4 && /^\.\d/.test(t.text)) throw new AsmError('real numbers are not supported', st.line, g[0].col);
          throw new AsmError(`unexpected '${t.text}' in ${st.op} list (missing comma?)`, st.line, t.col, t.text.length);
        }
        emitValue(e, g);
      }
    };
    if (st.args.length === 0) throw new AsmError(`${st.op} needs at least one value`, st.line, st.col, st.op.length);
    items(st.args, 0);
    const varName = (st as Stmt & { varName?: string }).varName ?? st.label?.name;
    if (varName) {
      const s = this.syms.get(varName);
      if (s && s.kind === 'var') s.count = count;
    }
    return out;
  }

  /**
   * The bytes of a DQ or DT value written as one number, which JavaScript's numbers cannot hold exactly; null for
   * any other expression. As in MASM, a decimal number after DT is packed BCD (two digits per byte, sign in the last).
   */
  private wideLiteral(st: Stmt, toks: Token[], size: number): number[] | null {
    const signed = toks[0].text === '-' || toks[0].text === '+';
    const t = toks[signed ? 1 : 0];
    const tooLarge = (x: Token) => new AsmError(`number '${x.text}' is too large`, st.line, x.col, x.text.length);
    if (!t?.wide || toks.length !== (signed ? 2 : 1)) {
      const big = toks.find((x) => x.wide && x.wide.value > 0xffffffffn);
      if (big) throw tooLarge(big);
      return null;
    }
    const negative = toks[0].text === '-';
    const { value, radix } = t.wide;
    if (size === 10 && radix === 10) {
      if (value >= 10n ** 18n) throw tooLarge(t);
      const bcd = littleEndian(BigInt(`0x${value}`), size);
      if (negative) bcd[9] = 0x80;
      return bcd;
    }
    const bits = BigInt(size * 8);
    if (negative ? value > 1n << (bits - 1n) : value >= 1n << bits) throw tooLarge(t);
    return littleEndian(negative ? -value : value, size);
  }

  private encodeInstruction(st: Stmt): number[] {
    const op = st.op;
    const ops = this.operands(st);
    const L = st.line;

    if (NO_OPERAND[op]) {
      if (op === 'PUSHA' || op === 'POPA') {
        this.warn(`${op} is an 80186 instruction (accepted for EMU8086 compatibility)`, L, st.col, op.length);
      }
      if (op === 'XLATB' && ops.length === 1) return [...this.segPrefix(ops[0]), 0xd7];
      this.expectCount(st, ops, 0);
      return [...NO_OPERAND[op]];
    }
    if (JCC[op] !== undefined) return this.encodeJcc(st, ops, JCC[op]);
    if (LOOPS[op] !== undefined) return this.encodeLoop(st, ops, LOOPS[op]);
    if (ALU_OPS[op] !== undefined) return this.encodeAlu(st, ops, ALU_OPS[op]);
    if (SHIFT_OPS[op] !== undefined) return this.encodeShift(st, ops, SHIFT_OPS[op]);
    if (GROUP3[op] !== undefined) {
      this.expectCount(st, ops, 1);
      const o = ops[0];
      if (o.kind === 'imm' && op === 'IMUL') throw new AsmError('IMUL with immediate operands is an 80186 instruction; on the 8086 use IMUL reg/mem', L, o.col);
      this.regOrMem(st, o, op);
      const size = o.kind === 'reg' ? o.reg.size : this.memSize(st, o);
      if (o.kind === 'reg' && o.reg.isSeg) throw new AsmError(`${op} cannot use a segment register`, L, o.col);
      return [...this.segPrefix(o), size === 1 ? 0xf6 : 0xf7, ...this.modrm(st, GROUP3[op], o)];
    }
    if (STRING_OPS[op] !== undefined) return this.encodeStringOp(st, ops, STRING_OPS[op]);
    if (PREFIXES[op] !== undefined) {
      this.expectCount(st, ops, 0);
      return [PREFIXES[op]];
    }

    switch (op) {
      case 'MOV': return this.encodeMov(st, ops);
      case 'PUSH':
      case 'POP': {
        this.expectCount(st, ops, 1);
        const o = ops[0];
        const push = op === 'PUSH';
        if (o.kind === 'reg') {
          if (o.reg.isSeg) {
            if (!push && o.reg.code === 1) throw new AsmError('POP CS is not allowed', L, o.col);
            return [(push ? 0x06 : 0x07) | (o.reg.code << 3)];
          }
          if (o.reg.size !== 2) throw new AsmError(`${op} needs a 16-bit operand (${o.reg.name} is 8-bit)`, L, o.col);
          return [(push ? 0x50 : 0x58) + o.reg.code];
        }
        if (o.kind === 'mem') {
          if (o.size === 1) throw new AsmError(`${op} needs a 16-bit operand`, L, o.col);
          return [...this.segPrefix(o), push ? 0xff : 0x8f, ...this.modrm(st, push ? 6 : 0, o)];
        }
        if (o.kind === 'imm' && push) {
          this.warn('PUSH immediate is an 80186 instruction (accepted for EMU8086 compatibility)', L, st.col, 4);
          const v = this.imm(st, o, 2);
          // EMU8086 uses the short sign-extended form (6A ib) when the value fits: PUSH 3 is 6A 03
          const sv = this.val(o.expr, L);
          if (sv.known && !sv.para && sv.v >= -128 && sv.v <= 127) return [0x6a, v & 0xff];
          return [0x68, v & 0xff, v >> 8];
        }
        throw new AsmError(`${op}: register or memory operand expected`, L, o.col);
      }
      case 'XCHG': {
        this.expectCount(st, ops, 2);
        let [a, b] = ops;
        this.regOrMem(st, a, op);
        this.regOrMem(st, b, op);
        if (a.kind === 'mem' && b.kind === 'mem') throw new AsmError('XCHG cannot exchange two memory operands', L, b.col);
        if ((a.kind === 'reg' && a.reg.isSeg) || (b.kind === 'reg' && b.reg.isSeg)) throw new AsmError('XCHG cannot use segment registers', L, a.col);
        if (a.kind === 'reg' && b.kind === 'reg') {
          if (a.reg.size !== b.reg.size) throw new AsmError(`operands do not match: ${a.reg.name} and ${b.reg.name} have different sizes`, L, b.col);
          if (a.reg.size === 2 && a.reg.code === 0) return [0x90 + b.reg.code];
          if (a.reg.size === 2 && b.reg.code === 0) return [0x90 + a.reg.code];
          // the second register goes in r/m: XCHG BX, CX is 87 D9
          return [a.reg.size === 1 ? 0x86 : 0x87, ...this.modrm(st, a.reg.code, b)];
        }
        if (a.kind === 'mem') [a, b] = [b, a];
        const ra = a as RegOperand;
        if (b.kind === 'reg') throw new AsmError('XCHG: invalid operands', L, b.col);
        const size = this.memSize(st, b, ra);
        return [...this.segPrefix(b), size === 1 ? 0x86 : 0x87, ...this.modrm(st, ra.reg.code, b)];
      }
      case 'TEST': {
        this.expectCount(st, ops, 2);
        let [a, b] = ops;
        if (a.kind === 'imm') [a, b] = [b, a];
        this.regOrMem(st, a, op);
        if (a.kind === 'reg' && a.reg.isSeg) throw new AsmError('TEST cannot use segment registers', L, a.col);
        if (b.kind === 'imm') {
          const size = a.kind === 'reg' ? a.reg.size : this.memSize(st, a, b);
          if (a.kind === 'reg' && a.reg.code === 0) {
            return size === 1 ? [0xa8, this.imm(st, b, 1)] : [0xa9, ...le16(this.imm(st, b, 2))];
          }
          const im = size === 1 ? [this.imm(st, b, 1)] : le16(this.imm(st, b, 2));
          return [...this.segPrefix(a), size === 1 ? 0xf6 : 0xf7, ...this.modrm(st, 0, a), ...im];
        }
        this.regOrMem(st, b, op);
        if (a.kind === 'mem' && b.kind === 'mem') throw new AsmError('TEST cannot use two memory operands', L, b.col);
        // with two registers the second goes in r/m: TEST BX, CX is 85 D9
        const reg = (a.kind === 'reg' ? a : b) as RegOperand;
        const rm = a.kind === 'reg' ? b : a;
        if (rm.kind === 'reg' && rm.reg.size !== reg.reg.size) throw new AsmError('operands do not match: different register sizes', L, rm.col);
        const size = rm.kind === 'reg' ? rm.reg.size : this.memSize(st, rm as MemOperand, reg);
        return [...this.segPrefix(rm), size === 1 ? 0x84 : 0x85, ...this.modrm(st, reg.reg.code, rm as RegOperand | MemOperand)];
      }
      case 'LEA':
      case 'LDS':
      case 'LES': {
        this.expectCount(st, ops, 2);
        const [a, bRaw] = ops;
        if (a.kind !== 'reg' || a.reg.size !== 2 || a.reg.isSeg) throw new AsmError(`${op}: first operand must be a 16-bit general register`, L, a.col);
        let b = bRaw;
        if (b.kind === 'imm') b = { kind: 'mem', size: 0, explicitSize: false, varSize: 0, seg: -1, base: -1, index: -1, disp: b.expr, col: b.col };
        if (b.kind !== 'mem') throw new AsmError(`${op}: second operand must be a memory reference`, L, b.col);
        if (op === 'LEA' && b.base < 0 && b.index < 0) {
          // EMU8086 4.08 assembles LEA of a direct address as MOV reg, imm16 (BE 15 01 for LEA SI, x),
          // keeping any explicit segment prefix (LEA SI, ES:x -> 26 BE ..), verified against its .list output.
          const d = b.disp ? this.offset(st, b.disp).v & 0xffff : 0;
          return [...this.segPrefix(b), 0xb8 + a.reg.code, ...le16(d)];
        }
        const opc = op === 'LEA' ? 0x8d : op === 'LDS' ? 0xc5 : 0xc4;
        return [...this.segPrefix(b), opc, ...this.modrm(st, a.reg.code, b)];
      }
      case 'INC':
      case 'DEC': {
        this.expectCount(st, ops, 1);
        const o = ops[0];
        this.regOrMem(st, o, op);
        const dec = op === 'DEC' ? 1 : 0;
        if (o.kind === 'reg') {
          if (o.reg.isSeg) throw new AsmError(`${op} cannot use a segment register`, L, o.col);
          if (o.reg.size === 2) return [0x40 + dec * 8 + o.reg.code];
          return [0xfe, 0xc0 | (dec << 3) | o.reg.code];
        }
        const size = this.memSize(st, o);
        return [...this.segPrefix(o), size === 1 ? 0xfe : 0xff, ...this.modrm(st, dec, o)];
      }
      case 'JMP': return this.encodeJmpCall(st, ops, false);
      case 'CALL': return this.encodeJmpCall(st, ops, true);
      case 'RET':
      case 'RETN':
      case 'RETF': {
        this.expectCount(st, ops, [0, 1]);
        const far = op === 'RETF' || (st.procFar && op === 'RET');
        if (ops.length === 0) return [far ? 0xcb : 0xc3];
        return [far ? 0xca : 0xc2, ...le16(this.imm(st, ops[0], 2))];
      }
      case 'INT': {
        this.expectCount(st, ops, 1);
        const n = this.imm(st, ops[0], 1);
        if (n < 0 || n > 255) throw new AsmError('interrupt number must be 0..255', L, ops[0].col);
        return n === 3 ? [0xcc] : [0xcd, n];
      }
      case 'IN':
      case 'OUT': {
        this.expectCount(st, ops, 2);
        const [a, b] = op === 'IN' ? ops : [ops[1], ops[0]];
        if (a.kind !== 'reg' || a.reg.code !== 0 || a.reg.isSeg) throw new AsmError(`${op}: the data operand must be AL or AX`, L, a.col);
        const w = a.reg.size === 2 ? 1 : 0;
        if (b.kind === 'reg' && b.reg.name === 'DX') return [(op === 'IN' ? 0xec : 0xee) | w];
        if (b.kind === 'imm') {
          const port = this.imm(st, b, 1);
          return [(op === 'IN' ? 0xe4 : 0xe6) | w, port];
        }
        throw new AsmError(`${op}: port must be an 8-bit constant or DX`, L, b.col);
      }
      case 'AAM':
      case 'AAD': {
        this.expectCount(st, ops, [0, 1]);
        const base = ops.length ? this.imm(st, ops[0], 1) : 10;
        return [op === 'AAM' ? 0xd4 : 0xd5, base];
      }
      case 'XLAT': {
        this.expectCount(st, ops, [0, 1]);
        return [...(ops.length ? this.segPrefix(ops[0]) : []), 0xd7];
      }
      case 'ESC':
        throw new AsmError('ESC (coprocessor) instructions are not supported', L, st.col, 3);
    }
    throw new AsmError(`unknown instruction '${op}'`, L, st.col, op.length);
  }

  /**
   * MOV between AL/AX and a direct address has a short form (A0-A3). EMU8086 uses it unless the variable is declared
   * in another size (`w1 DW 1` / `MOV AL, BYTE PTR w1` is 8A 06), and then ignores a written size, even a wrong one:
   * `week DB 0` / `MOV w. week, AL` is A2 (its datefile example).
   */
  private shortAccumulator(m: MemOperand, r: RegOperand): boolean {
    if (r.reg.code !== 0 || m.base >= 0 || m.index >= 0) return false;
    if (m.explicitSize && m.size === 4) return false;
    return !m.varSize || m.varSize === r.reg.size || (m.varSize >= 4 && r.reg.size === 2);
  }

  /** `label` or `label + 2`. */
  private isLabel(e: Expr): boolean {
    if (e.k === 'bin' && (e.op === '+' || e.op === '-')) return this.isLabel(e.l);
    return e.k === 'sym' && ['label', 'proc'].includes(this.syms.get(e.name)?.kind ?? '');
  }

  private encodeMov(st: Stmt, ops: Operand[]): number[] {
    this.expectCount(st, ops, 2);
    let a = ops[0];
    let b = ops[1];
    const L = st.line;
    if (a.kind === 'imm' && this.isLabel(a.expr)) {
      // EMU8086 writes to memory in MOV label, x, with the size of x; no other instruction does that, and it never
      // uses the short accumulator form here (varSize -1)
      a = { kind: 'mem', size: (a.ptrSize ?? 0), explicitSize: !!a.ptrSize, varSize: -1, seg: -1, base: -1, index: -1, disp: a.expr, col: a.col };
    }
    if (a.kind === 'imm' || a.kind === 'far') throw new AsmError('MOV: the destination cannot be an immediate value', L, a.col);
    if (b.kind === 'far') throw new AsmError('MOV: invalid source operand', L, b.col);
    if (a.kind === 'reg' && a.reg.isSeg) {
      if (a.reg.code === 1) throw new AsmError('MOV: CS cannot be a destination (use a far JMP to change CS)', L, a.col);
      if (b.kind === 'imm') {
        throw new AsmError(`wrong parameters: cannot use segment register with an immediate value; load a general register first (e.g. MOV AX, value / MOV ${a.reg.name}, AX)`, L, b.col);
      }
      if (b.kind === 'reg' && (b.reg.isSeg || b.reg.size !== 2)) throw new AsmError(`MOV ${a.reg.name}: source must be a 16-bit general register or memory`, L, b.col);
      if (b.kind === 'mem' && b.size === 1) throw new AsmError('operands do not match: segment registers are 16-bit', L, b.col);
      return [...this.segPrefix(b), 0x8e, ...this.modrm(st, a.reg.code, b as RegOperand | MemOperand)];
    }
    if (b.kind === 'imm' && !this.segmented && b.expr.k === 'sym' && /^@(DATA|CODE)$/.test(b.expr.name) && !this.syms.has(b.expr.name)) {
      b = { kind: 'reg', reg: lookupReg('CS')!, col: b.col };
    }
    if (b.kind === 'imm' && !this.segmented && b.expr.k === 'un' && b.expr.op === 'SEG') {
      // COM programs have one segment: EMU8086 assembles MOV AX, SEG var as MOV AX, CS (8C C8), and
      // MOV var, SEG name as MOV var, CS (8C 0E ..)
      this.evaluate(stripBrackets(b.expr.e), L); // reports an undefined name
      b = { kind: 'reg', reg: lookupReg('CS')!, col: b.col };
    }
    if (b.kind === 'reg' && b.reg.isSeg) {
      if (a.kind === 'reg' && a.reg.size !== 2) throw new AsmError(`operands do not match: ${a.reg.name} is 8-bit, ${b.reg.name} is 16-bit`, L, a.col);
      if (a.kind === 'mem' && a.size === 1) throw new AsmError('operands do not match: segment registers are 16-bit', L, a.col);
      return [...this.segPrefix(a), 0x8c, ...this.modrm(st, b.reg.code, a)];
    }
    if (a.kind === 'reg') {
      const size = a.reg.size;
      if (b.kind === 'imm') {
        return size === 1 ? [0xb0 + a.reg.code, this.imm(st, b, 1)] : [0xb8 + a.reg.code, ...le16(this.imm(st, b, 2))];
      }
      if (b.kind === 'reg') {
        if (b.reg.size !== size) throw new AsmError(`operands do not match: ${a.reg.name} is ${size * 8}-bit, ${b.reg.name} is ${b.reg.size * 8}-bit`, L, b.col);
        return [size === 1 ? 0x8a : 0x8b, ...this.modrm(st, a.reg.code, b)];
      }
      const short = this.shortAccumulator(b, a);
      if (!short) this.memSize(st, b, a);
      if (short) {
        const d = b.disp ? this.offset(st, b.disp).v & 0xffff : 0;
        return [...this.segPrefix(b), size === 1 ? 0xa0 : 0xa1, ...le16(d)];
      }
      return [...this.segPrefix(b), size === 1 ? 0x8a : 0x8b, ...this.modrm(st, a.reg.code, b)];
    }
    // a is memory
    if (b.kind === 'mem') throw new AsmError('MOV cannot copy memory to memory; use a register in between', L, b.col);
    if (b.kind === 'reg') {
      const short = this.shortAccumulator(a, b);
      const size = short ? b.reg.size : this.memSize(st, a, b);
      if (short) {
        const d = a.disp ? this.offset(st, a.disp).v & 0xffff : 0;
        return [...this.segPrefix(a), size === 1 ? 0xa2 : 0xa3, ...le16(d)];
      }
      return [...this.segPrefix(a), size === 1 ? 0x88 : 0x89, ...this.modrm(st, b.reg.code, a)];
    }
    const size = this.memSize(st, a, b);
    const im = size === 1 ? [this.imm(st, b, 1)] : le16(this.imm(st, b, 2));
    return [...this.segPrefix(a), size === 1 ? 0xc6 : 0xc7, ...this.modrm(st, 0, a), ...im];
  }

  private encodeAlu(st: Stmt, ops: Operand[], n: number): number[] {
    this.expectCount(st, ops, 2);
    const [a, b] = ops;
    const L = st.line;
    const name = st.op;
    if (a.kind === 'imm' || a.kind === 'far') throw new AsmError(`${name}: the destination cannot be an immediate value`, L, a.col);
    if ((a.kind === 'reg' && a.reg.isSeg) || (b.kind === 'reg' && b.reg.isSeg)) throw new AsmError(`${name} cannot use segment registers`, L, a.col);
    if (b.kind === 'far') throw new AsmError(`${name}: invalid operand`, L, b.col);
    if (b.kind === 'imm') {
      const size = a.kind === 'reg' ? a.reg.size : this.memSize(st, a, b);
      if (a.kind === 'reg' && a.reg.code === 0) {
        return size === 1 ? [0x04 | (n << 3), this.imm(st, b, 1)] : [0x05 | (n << 3), ...le16(this.imm(st, b, 2))];
      }
      if (size === 1) return [...this.segPrefix(a), 0x80, ...this.modrm(st, n, a), this.imm(st, b, 1)];
      this.imm(st, b, 2); // range check
      const v = this.val(b.expr, L);
      const w = v.v & 0xffff;
      if (v.known && !v.para && (w <= 0x7f || w >= 0xff80)) {
        return [...this.segPrefix(a), 0x83, ...this.modrm(st, n, a), v.v & 0xff];
      }
      return [...this.segPrefix(a), 0x81, ...this.modrm(st, n, a), ...le16(this.imm(st, b, 2))];
    }
    if (a.kind === 'reg' && b.kind === 'reg') {
      if (a.reg.size !== b.reg.size) throw new AsmError(`operands do not match: ${a.reg.name} is ${a.reg.size * 8}-bit, ${b.reg.name} is ${b.reg.size * 8}-bit`, L, b.col);
      return [(n << 3) | (a.reg.size === 1 ? 2 : 3), ...this.modrm(st, a.reg.code, b)];
    }
    if (a.kind === 'reg' && b.kind === 'mem') {
      const size = this.memSize(st, b, a);
      return [...this.segPrefix(b), (n << 3) | (size === 1 ? 2 : 3), ...this.modrm(st, a.reg.code, b)];
    }
    if (a.kind === 'mem' && b.kind === 'reg') {
      const size = this.memSize(st, a, b);
      return [...this.segPrefix(a), (n << 3) | (size === 1 ? 0 : 1), ...this.modrm(st, b.reg.code, a)];
    }
    throw new AsmError(`${name} cannot use two memory operands; use a register in between`, L, b.col);
  }

  private encodeShift(st: Stmt, ops: Operand[], n: number): number[] {
    this.expectCount(st, ops, 2);
    const [a, b] = ops;
    const L = st.line;
    this.regOrMem(st, a, st.op);
    if (a.kind === 'reg' && a.reg.isSeg) throw new AsmError(`${st.op} cannot use a segment register`, L, a.col);
    const size = a.kind === 'reg' ? a.reg.size : this.memSize(st, a);
    const base = size === 1 ? 0xd0 : 0xd1;
    if (b.kind === 'reg') {
      if (b.reg.name !== 'CL') throw new AsmError(`${st.op}: the count must be 1, a constant, or CL`, L, b.col);
      return [...this.segPrefix(a), base | 2, ...this.modrm(st, n, a)];
    }
    if (b.kind !== 'imm') throw new AsmError(`${st.op}: the count must be 1, a constant, or CL`, L, b.col);
    const v = this.val(b.expr, L);
    if (!v.known && !this.final) return [...this.segPrefix(a), base, ...this.modrm(st, n, a)];
    if (v.v < 1 || v.v > 31) throw new AsmError(`${st.op}: shift count must be between 1 and 31 (or CL)`, L, b.col);
    const one = [...this.segPrefix(a), base, ...this.modrm(st, n, a)];
    if (v.v > 1 && this.final) {
      this.notes.push(`line ${L}: ${st.op} with count ${v.v} assembled as ${v.v} x "${st.op} ..., 1" (8086 has no immediate shift count)`);
    }
    const out: number[] = [];
    for (let i = 0; i < v.v; i++) out.push(...one);
    return out;
  }

  private encodeStringOp(st: Stmt, ops: Operand[], base: number): number[] {
    const L = st.line;
    if (ops.length === 0) throw new AsmError(`${st.op} needs operands; or use ${st.op}B / ${st.op}W`, L, st.col, st.op.length);
    let size: 0 | 1 | 2 = 0;
    let srcSeg: number[] = [];
    for (const o of ops) {
      if (o.kind !== 'mem') throw new AsmError(`${st.op}: memory operands expected`, L, o.col);
      if (o.size === 1 || o.size === 2) size = o.size;
    }
    if (!size) throw new AsmError('operand size is unknown: use BYTE PTR or WORD PTR', L, ops[0].col);
    const srcIndex = base === 0xa4 || base === 0xa6 ? 1 : base === 0xac ? 0 : -1;
    if (base === 0xa6) {
      // CMPS source is the first operand
      const src = ops[0] as MemOperand;
      if (src.seg >= 0 && src.seg !== 3) srcSeg = [0x26 | (src.seg << 3)];
    } else if (srcIndex >= 0 && ops[srcIndex]) {
      const src = ops[srcIndex] as MemOperand;
      if (src.seg >= 0 && src.seg !== 3) srcSeg = [0x26 | (src.seg << 3)];
    }
    return [...srcSeg, base | (size === 2 ? 1 : 0)];
  }

  private jumpTarget(st: Stmt, o: Operand): Val {
    if (o.kind !== 'imm') throw new AsmError(`${st.op}: label or address expected`, st.line, o.col);
    const v = this.offset(st, o.expr);
    if (this.final && this.segmented && v.seg !== undefined && v.seg !== st.seg) {
      const far = st.op === 'JMP' || st.op === 'CALL' ? `; use ${st.op} FAR PTR` : ' and only JMP and CALL can reach another segment';
      throw new AsmError(`the target of ${st.op} is in segment ${this.segs[v.seg].name || 'before the first one'}${far}`, st.line, o.col);
    }
    return v;
  }

  private encodeJcc(st: Stmt, ops: Operand[], opcode: number): number[] {
    this.expectCount(st, ops, 1);
    const t = this.jumpTarget(st, ops[0]);
    const addr = st.address + st.prefixes.length;
    if (!st.longJump) {
      const rel = t.v - (addr + 2);
      if (!t.known || (rel >= -128 && rel <= 127)) return [opcode, rel & 0xff];
      if (ops[0].distance === 'short') {
        throw new AsmError(`condition jump out of range by ${rel > 0 ? rel - 127 : -128 - rel} bytes`, st.line, ops[0].col);
      }
      st.longJump = true;
      this.changed = true;
    }
    const rel16 = (t.v - (addr + 5)) & 0xffff;
    if (this.final) {
      this.notes.push(`line ${st.line}: ${st.op} target is out of short range; replaced with the opposite jump + JMP (5 bytes)`);
    }
    return [opcode ^ 1, 3, 0xe9, rel16 & 0xff, rel16 >> 8];
  }

  private encodeLoop(st: Stmt, ops: Operand[], opcode: number): number[] {
    this.expectCount(st, ops, 1);
    const t = this.jumpTarget(st, ops[0]);
    const addr = st.address + st.prefixes.length;
    const rel = t.v - (addr + 2);
    if (st.op === 'JCXZ' || st.op === 'LOOP') {
      if (!st.longJump && t.known && (rel < -128 || rel > 127)) {
        st.longJump = true;
        this.changed = true;
      }
      if (st.longJump) {
        // EMU8086's replacements, also after SHORT. Both change flags that the short instruction leaves alone.
        // LOOPE and LOOPNE stay errors: EMU8086's code for them (LOOPNE or LOOPE over the JMP) also jumps when
        // CX reaches 0, so the loop would not end.
        if (st.op === 'LOOP') {
          if (this.final) this.notes.push(`line ${st.line}: LOOP target is out of short range; replaced with DEC CX + JCXZ + JMP (6 bytes)`);
          return [0x49, 0xe3, 3, 0xe9, ...le16((t.v - (addr + 6)) & 0xffff)];
        }
        if (this.final) this.notes.push(`line ${st.line}: JCXZ target is out of short range; replaced with OR CX, CX + JNZ + JMP (7 bytes)`);
        return [0x0b, 0xc9, 0x75, 3, 0xe9, ...le16((t.v - (addr + 7)) & 0xffff)];
      }
    }
    if (this.final && t.known && (rel < -128 || rel > 127)) {
      throw new AsmError(`${st.op} target is out of range by ${rel > 0 ? rel - 127 : -128 - rel} bytes (limit is -128..+127)`, st.line, ops[0].col);
    }
    return [opcode, rel & 0xff];
  }

  private encodeJmpCall(st: Stmt, ops: Operand[], call: boolean): number[] {
    this.expectCount(st, ops, 1);
    const o = ops[0];
    const L = st.line;
    if (o.kind === 'far') {
      const s = this.val(o.seg, L);
      if (s.para) this.relocAt = [-2];
      const seg = s.v & 0xffff;
      const off = this.offset(st, o.off).v & 0xffff;
      return [call ? 0x9a : 0xea, ...le16(off), ...le16(seg)];
    }
    if (o.kind === 'reg') {
      if (o.reg.size !== 2 || o.reg.isSeg) throw new AsmError(`${st.op}: register must be a 16-bit general register`, L, o.col);
      return [0xff, 0xc0 | ((call ? 2 : 4) << 3) | o.reg.code];
    }
    if (o.kind === 'mem') {
      const far = o.distance === 'far' || o.size === 4;
      return [...this.segPrefix(o), 0xff, ...this.modrm(st, (call ? 2 : 4) + (far ? 1 : 0), o)];
    }
    if (this.segmented && o.kind === 'imm') {
      // EMU8086 has no far jump or call to a label: it refuses CALL and assembles a near JMP, which goes to the
      // wrong place when the label is in another segment
      const t = this.offset(st, o.expr);
      const farProc = o.expr.k === 'sym' && this.syms.get(o.expr.name)?.far && o.distance !== 'near';
      const other = t.seg !== undefined && t.seg !== st.seg;
      if (t.seg !== undefined && (other ? o.distance === 'far' || farProc : o.distance === 'far' && call)) {
        this.relocAt = [-2];
        return [call ? 0x9a : 0xea, ...le16(t.v & 0xffff), ...le16(this.segs[t.seg].base / 16)];
      }
    } else if (o.distance === 'far') throw new AsmError(`far ${st.op} to a label needs an explicit segment (${st.op} segment:offset)`, L, o.col);
    const t = this.jumpTarget(st, o);
    const addr = st.address + st.prefixes.length;
    if (call && o.kind === 'imm' && o.expr.k === 'sym' && this.syms.get(o.expr.name)?.far) {
      // same-segment FAR PROC: PUSH CS + near CALL, so its RETF returns here (MASM does the same)
      return [0x0e, 0xe8, ...le16((t.v - (addr + 4)) & 0xffff)];
    }
    if (call) return [0xe8, ...le16((t.v - (addr + 3)) & 0xffff)];
    if (o.distance !== 'near' && !st.longJump) {
      const rel = t.v - (addr + 2);
      if (!t.known || (rel >= -128 && rel <= 127)) return [0xeb, rel & 0xff];
      if (o.distance === 'short') throw new AsmError(`short jump out of range by ${rel > 0 ? rel - 127 : -128 - rel} bytes`, L, o.col);
      st.longJump = true;
      this.changed = true;
    }
    return [0xe9, ...le16((t.v - (addr + 3)) & 0xffff)];
  }
}

function le16(v: number): number[] {
  return [v & 0xff, (v >> 8) & 0xff];
}

function littleEndian(v: bigint, size: number): number[] {
  return Array.from({ length: size }, (_, i) => Number((v >> BigInt(8 * i)) & 0xffn));
}

/** Reads `[x]` as `x` (for OFFSET var[2]); registers inside still fail when evaluated. */
function stripBrackets(e: Expr): Expr {
  switch (e.k) {
    case 'mem': return stripBrackets(e.e);
    case 'un': return { ...e, e: stripBrackets(e.e) };
    case 'bin': return { ...e, l: stripBrackets(e.l), r: stripBrackets(e.r) };
    default: return e;
  }
}

function containsRegOrMem(e: Expr): boolean {
  switch (e.k) {
    case 'reg': case 'mem': case 'seg': return true;
    case 'un': return containsRegOrMem(e.e);
    case 'bin': return containsRegOrMem(e.l) || containsRegOrMem(e.r);
    default: return false;
  }
}
