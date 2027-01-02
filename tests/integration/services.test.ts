// Command-line parameters, printer services and "stop on condition". Expected values come from EMU8086 4.08.
import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { AX, CX } from '../../src/cpu/cpu';
import { Machine } from '../../src/debug/machine';
import { EmulatorSession, type Scheduler, type SessionEvent } from '../../src/debug/session';
import { Printer } from '../../src/devices/virtual/printer';
import { DEFAULT_CONDITION, OPERANDS, conditionTest, type StopCondition } from '../../src/ui/stopCondition';

function load(...lines: string[]): Machine {
  const r = assemble(lines.join('\n'));
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const m = new Machine();
  m.load(r, 'test.asm');
  return m;
}

describe('command-line parameters', () => {
  const tail = (m: Machine, n = 12) => Array.from(m.mem.bytes.slice(0x7080, 0x7080 + n));
  const codes = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

  for (const [kind, lines] of [['COM', ['org 100h', 'ret']], ['EXE', ['#make_exe#', 'start: nop', 'end start']]] as const) {
    it(`${kind}: the PSP gets the length, a space, the text and a carriage return after a reset`, () => {
      const m = load(...lines);
      expect(tail(m, 3)).toEqual([0, 13, 0]);
      m.setCommandLine('p1 p2');
      expect(tail(m, 3)).toEqual([0, 13, 0]); // only from the next reset on
      m.reset();
      expect(tail(m, 9)).toEqual([6, ...codes(' p1 p2'), 13, 0]);
      m.setCommandLine(' A  /b "x" '); // a space that is already there is not doubled
      m.reset();
      expect(tail(m, 13)).toEqual([11, ...codes(' A  /b "x" '), 13]);
      m.setCommandLine('');
      m.reset();
      expect(tail(m, 3)).toEqual([0, 13, 0]);
    });
  }

  it('a long text does not reach the program, and characters that DOS does not have become question marks', () => {
    const m = load('org 100h', 'mov ax, 1234h', 'ret');
    m.setCommandLine('x'.repeat(300));
    m.reset();
    expect(m.mem.bytes[0x7080]).toBe(126);
    expect(Array.from(m.mem.bytes.slice(0x70fe, 0x7104))).toEqual([0x78, 13, 0xb8, 0x34, 0x12, 0xc3]);
    m.setCommandLine('aé€ b');
    m.reset();
    expect(tail(m, 8)).toEqual([6, 32, 0x61, 0x82, 0x3f, 32, 0x62, 13]);
  });

  it('they are kept for the next program', () => {
    const m = load('org 100h', 'ret');
    m.setCommandLine('/x');
    m.load(assemble('org 100h\nnop\nret'), 'other.asm');
    expect(tail(m, 5)).toEqual([3, ...codes(' /x'), 13]);
  });
});

describe('printer services', () => {
  const print = (...lines: string[]) => {
    const m = load('org 100h', ...lines);
    const printer = new Printer(m.ports, () => 33, () => {});
    let asked = 0;
    m.onPrint = () => asked++;
    return { m, printer, asked: () => asked };
  };

  it('INT 21h/05h prints DL on the virtual printer and returns it in AL', () => {
    const { m, printer, asked } = print('mov ax, 0577h', "mov dl, 'H'", 'int 21h', 'mov cx, ax', "mov dl, 'i'", 'int 21h', 'mov dl, 10', 'int 21h', "mov dl, '!'", 'int 21h', 'ret');
    m.run(1000);
    expect(printer.lines).toEqual(['Hi', '!']);
    expect(m.cpu.regs[CX]).toBe(0x0548);
    expect(asked()).toBe(4);
    expect(m.stopEvent?.reason).toBe('exit');
  });

  it('INT 17h prints AL with function 0, and every function returns status 50h', () => {
    const { m, printer } = print('mov dx, 0', "mov ax, 'B'", 'int 17h', 'push ax', 'mov ah, 1', 'int 17h', 'push ax', 'mov ah, 2', 'int 17h', 'push ax', 'hlt');
    m.run(1000);
    expect(printer.lines).toEqual(['B']);
    expect([0xfff8, 0xfffa, 0xfffc].map((sp) => m.mem.read16(0x700, sp))).toEqual([0x5042, 0x5042, 0x5042]);
  });

  it('other INT 17h functions stop with a message', () => {
    const { m } = print('mov ah, 3', 'int 17h');
    m.run(100);
    expect(m.stopEvent).toMatchObject({ reason: 'unsupported', message: expect.stringContaining('INT 17h function 03h') });
  });
});

describe('stop on condition', () => {
  /** Runs until the condition is true; null when it never is. */
  const stopsAt = (m: Machine, c: Partial<StopCondition>): string | null => {
    m.reset();
    m.stopWhen = conditionTest(m, { ...DEFAULT_CONDITION, ...c });
    const r = m.run(5000);
    return r.condition ? m.cpu.ip.toString(16) : null;
  };
  const loop = () => load('org 100h', 'mov ax, 1', 'mov bx, 2', 'l: inc ax', 'cmp ax, 9', 'add bx, 3', 'jmp l', 'v db 7');

  it('stops after the instruction that makes it true', () => {
    const m = loop();
    expect(stopsAt(m, { expression: '5' })).toBe('107');
    expect(m.cpu.regs[AX]).toBe(5);
    // it is still true after the next one
    expect(m.run(100)).toMatchObject({ condition: true, count: 1 });
    expect(stopsAt(m, { expression: '0' })).toBe(null); // true only before the first instruction
    expect(stopsAt(m, { operand: 'BX', expression: '4+4' })).toBe('10d');
    expect(stopsAt(m, { relation: '<>', expression: '0' })).toBe('103');
    expect(stopsAt(m, { operand: 'IP', expression: '010Ah' })).toBe('10a');
    expect(stopsAt(m, { operand: 'Zero Flag', expression: '1' })).toBe('10a');
    expect(m.cpu.regs[AX]).toBe(9);
  });

  it('an empty or wrong expression never stops', () => {
    for (const expression of ['', ' ', 'zz', 'bx', 'FFFBh', '5/0']) expect(stopsAt(loop(), { expression, relation: '<>' })).toBe(null);
  });

  it('compares words as signed and bytes as unsigned numbers', () => {
    const words = load('org 100h', 'mov ax, 0FFFFh', 'mov ax, 0FFFBh', 'mov ax, 5', 'nop', 'l: jmp l');
    expect(stopsAt(words, { expression: '0FFFFh' })).toBe('103');
    expect(stopsAt(words, { expression: '-1' })).toBe('103');
    expect(stopsAt(words, { expression: '0xFFFB' })).toBe('106');
    expect(stopsAt(words, { expression: '0FFFAh + 1' })).toBe('106');
    expect(stopsAt(words, { expression: '6', relation: '<' })).toBe('103');
    expect(stopsAt(words, { expression: '5', relation: '>' })).toBe(null);
    const bytes = load('org 100h', 'mov v, 80h', 'mov v, 0FFh', 'mov v, 5', 'nop', 'l: jmp l', 'v db 7');
    const at = { operand: 'byte at:', address: '0700:0112' };
    expect(stopsAt(bytes, { ...at, expression: '0FFh' })).toBe('10a');
    expect(stopsAt(bytes, { ...at, expression: '-1' })).toBe('10a');
    expect(stopsAt(bytes, { ...at, expression: '7Fh', relation: '>' })).toBe('105');
    expect(stopsAt(bytes, { ...at, expression: '5', relation: '<' })).toBe(null);
  });

  it('memory addresses can have registers and names', () => {
    const m = loop();
    expect(stopsAt(m, { operand: 'word at:', address: '700:100', expression: '1B8h' })).toBe('103');
    expect(stopsAt(m, { operand: 'byte at:', address: 'v', expression: '7' })).toBe('103');
    expect(stopsAt(m, { operand: 'word at:', address: 'DS:[IP]', expression: '93Dh' })).toBe('107'); // CMP AX, 9
    expect(stopsAt(m, { operand: 'byte at:', address: 'nowhere', expression: '7' })).toBe(null);
  });

  it('every operand can be read', () => {
    const m = loop();
    for (const operand of OPERANDS) expect([null, '103']).toContain(stopsAt(m, { operand, expression: '0', relation: '>=' }));
  });

  it('a session stops Run and Run Until, and a reset or step back clears the mark', () => {
    const due: (() => void)[] = [];
    const scheduler: Scheduler = { schedule: (fn) => due.push(fn), cancel: () => {}, now: () => 0 };
    const s = new EmulatorSession(scheduler);
    const events: SessionEvent[] = [];
    s.onEvent((e) => events.push(e));
    s.load(assemble('org 100h\nmov ax, 1\nl: inc ax\njmp l'), 'x.asm');
    s.machine.stopWhen = conditionTest(s.machine, { ...DEFAULT_CONDITION, expression: '5' });
    s.toggleRun();
    expect([s.running, s.machine.cpu.regs[AX], s.machine.conditionMet]).toEqual([false, 5, true]);
    s.stepBack();
    expect(s.machine.conditionMet).toBe(false);
    s.step();
    expect(s.machine.conditionMet).toBe(true);
    s.reset();
    expect(s.machine.conditionMet).toBe(false);
    s.runUntil(0x7fff0);
    expect([s.running, s.machine.cpu.regs[AX]]).toEqual([false, 5]);
    expect(events).toEqual([{ kind: 'condition' }, { kind: 'condition' }]);
  });
});

describe('DQ and DT', () => {
  const bytes = (...lines: string[]) => {
    const r = assemble(['org 100h', ...lines].join('\n'));
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    return Array.from(r.bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
  };
  const error = (line: string) => assemble(`org 100h\n${line}`).diagnostics.find((d) => d.severity === 'error')?.message;

  it('DQ stores eight bytes, exactly', () => {
    expect(bytes('dq 123456789ABCDEF0h')).toBe('f0 de bc 9a 78 56 34 12');
    expect(bytes('dq 18446744073709551615')).toBe('ff ff ff ff ff ff ff ff');
    expect(bytes('dq -2')).toBe('fe ff ff ff ff ff ff ff');
    expect(bytes('dq 1+2, ?')).toBe('03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00');
    expect(bytes('dq 2 dup(5)')).toBe('05 00 00 00 00 00 00 00 05 00 00 00 00 00 00 00');
    expect(bytes('nop', 'x dq x')).toBe('90 01 01 00 00 00 00 00 00');
  });

  it('DT stores ten bytes, and a decimal number as packed BCD', () => {
    expect(bytes('dt 1234567890')).toBe('90 78 56 34 12 00 00 00 00 00');
    expect(bytes('dt -25')).toBe('25 00 00 00 00 00 00 00 00 80');
    expect(bytes('dt 112233445566778899AAh')).toBe('aa 99 88 77 66 55 44 33 22 11');
    expect(bytes('.radix 16', 'dt 25')).toBe('25 00 00 00 00 00 00 00 00 00');
  });

  it('reports numbers that do not fit, real numbers and strings', () => {
    expect(error('dq 18446744073709551616')).toContain('too large');
    expect(error('dq 123456789ABh + 1')).toContain('too large');
    expect(error('dt 1234567890123456789')).toContain('too large');
    expect(error('dd 123456789ABh')).toContain('too large');
    expect(error('dq 1.5')).toBe('real numbers are not supported');
    expect(error("dq 'ABC'")).toContain('DQ cannot be used to declare strings');
    expect(error('x dq 1\ninc x')).toContain('needs WORD PTR or BYTE PTR');
  });

  it('a word of the variable is read like one of DD, and the program gets a warning', () => {
    expect(bytes('mov ax, x', 'mov dx, x+2', 'inc word ptr x', 'x dq 1')).toBe('a1 0b 01 8b 16 0d 01 ff 06 0b 01 01 00 00 00 00 00 00 00');
    const r = assemble('org 100h\nx dq 1, 2');
    expect(r.symbols[0]).toMatchObject({ size: 8, count: 2 });
    expect(r.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', line: 2, message: expect.stringContaining('EMU8086 4.08 does not have it') })]);
  });
});

it('LABEL needs a name and a type', () => {
  const error = (line: string) => assemble(`org 100h\n${line}`).diagnostics[0]?.message;
  expect(error('t8 label')).toContain('needs a type');
  expect(error('label byte')).toContain('needs a name');
});
