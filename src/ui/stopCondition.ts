/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * EMU8086 4.08's "stop on condition": what its window compares, and how. Registers and words are signed there, bytes
 * are unsigned. An expression that is empty or cannot be read never stops the program.
 */
import { evaluate } from '../debug/calc';
import type { Machine } from '../debug/machine';
import { AF, AX, BP, BX, CF, CX, DF, DI, DX, IF, OF, PF, SF, SI, SP, ZF } from '../cpu/cpu';
import { physical } from '../cpu/memory';
import { parseAddress } from './addressParser';

export const RELATIONS = ['=', '<', '<=', '>', '>=', '<>'] as const;
export type Relation = (typeof RELATIONS)[number];

export interface StopCondition {
  operand: string;
  relation: Relation;
  expression: string;
  /** For `byte at:` and `word at:`. */
  address: string;
}

export const DEFAULT_CONDITION: StopCondition = { operand: 'AX', relation: '=', expression: '', address: '0700:0100' };

const REGISTERS: Record<string, number> = { AX, BX, CX, DX, SP, BP, SI, DI };
const SEGMENTS: Record<string, number> = { CS: 1, SS: 2, DS: 3, ES: 0 };
const FLAGS: Record<string, number> = {
  'Carry Flag': CF, 'Zero Flag': ZF, 'Sign Flag': SF, Overflow: OF, Parity: PF, Auxiliary: AF, Interrupt: IF, Direction: DF,
};
export const BYTE_AT = 'byte at:';
export const WORD_AT = 'word at:';

/** In the order of EMU8086's list. */
export const OPERANDS = ['AX', 'BX', 'CX', 'DX', 'CS', 'IP', 'SS', 'SP', 'BP', 'SI', 'DI', 'DS', 'ES', BYTE_AT, WORD_AT, ...Object.keys(FLAGS)];

export const inMemory = (operand: string): boolean => operand === BYTE_AT || operand === WORD_AT;

/** Value of the expression, or null when it is empty or wrong. */
export function expressionValue(text: string): number | null {
  try {
    return evaluate(text);
  } catch {
    return null;
  }
}

const signed16 = (v: number) => (v << 16) >> 16;

function reader(m: Machine, operand: string, address: string): () => number | null {
  const { cpu, mem } = m;
  if (inMemory(operand)) {
    const read = operand === BYTE_AT
      ? (segment: number, offset: number) => mem.read8(physical(segment, offset))
      : (segment: number, offset: number) => signed16(mem.read16(segment, offset));
    // plain numbers are read once; an address with registers or names can change while the program runs
    const fixed = /^\s*[0-9a-f]+h?\s*:\s*[0-9a-f]+h?\s*$/i.test(address) ? parseAddress(address, m) : null;
    return () => {
      const at = fixed ?? parseAddress(address, m);
      return at && read(at.segment, at.offset);
    };
  }
  if (FLAGS[operand]) return () => (cpu.flags & FLAGS[operand] ? 1 : 0);
  if (operand === 'IP') return () => signed16(cpu.ip);
  if (SEGMENTS[operand] !== undefined) return () => signed16(cpu.sregs[SEGMENTS[operand]]);
  return () => signed16(cpu.regs[REGISTERS[operand]]);
}

/** A test for `Machine.stopWhen`, or null when the condition can never be true. */
export function conditionTest(m: Machine, c: StopCondition): (() => boolean) | null {
  const value = expressionValue(c.expression);
  if (value === null) return null;
  const right = c.operand === BYTE_AT ? value & 0xff : signed16(value);
  const read = reader(m, c.operand, c.address);
  const compare: Record<Relation, (left: number) => boolean> = {
    '=': (v) => v === right, '<': (v) => v < right, '<=': (v) => v <= right,
    '>': (v) => v > right, '>=': (v) => v >= right, '<>': (v) => v !== right,
  };
  const holds = compare[c.relation];
  return () => {
    const v = read();
    return v !== null && holds(v);
  };
}
