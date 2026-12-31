import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { buildExe, parseExe } from '../../src/assembler/exe';
import { AX, BX, CS, CX, DS, ES, SP, SS } from '../../src/cpu/cpu';
import { runDebugCommand, type DebugContext } from '../../src/debug/debugCommands';
import { Machine } from '../../src/debug/machine';
import { EmulatorSession } from '../../src/debug/session';
import { parseAddress } from '../../src/ui/addressParser';

const errors = (source: string) => assemble(source).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.line}: ${d.message}`);

function load(source: string): Machine {
  const r = assemble(source);
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const m = new Machine();
  m.load(r, 'prog.asm');
  return m;
}

function run(m: Machine): string | undefined {
  for (let i = 0; i < 10_000; i++) {
    const { stop } = m.step();
    if (stop) return stop.reason;
  }
  return undefined;
}

const PROGRAM = `data segment
a db 5
w dw 1234h
data ends
stk segment stack
dw 8 dup(0)
stk ends
code segment
start: mov ax, data
mov ds, ax
mov al, a
mov ah, 4ch
int 21h
code ends
end start`;

describe('loading an EXE program', () => {
  it('sets the registers and memory as EMU8086 4.08 does', () => {
    const m = load(PROGRAM);
    const { regs, sregs, ip } = m.cpu;
    // image: DATA at 0, STK at 10h, CODE at 20h
    expect([sregs[DS], sregs[ES], sregs[SS], sregs[CS], ip, regs[SP]]).toEqual([0x700, 0x700, 0x711, 0x712, 0, 0x10]);
    expect(regs[CX]).toBe(0x2c); // image size
    expect(m.program?.executableName).toBe('prog.exe_');
    const at = (address: number, n: number) => Array.from(m.mem.bytes.slice(address, address + n));
    expect(at(0x7000, 2)).toEqual([0xcd, 0x20]);
    expect(at(0x7080, 2)).toEqual([0, 0x0d]);
    expect(at(0x7120, 3)).toEqual([0xb8, 0x10, 0x07]); // MOV AX, 0710h: relocated
    expect(at(0x712c, 21)).toEqual([...new Array(20).fill(0x90), 0xf4]);
    m.step();
    m.step();
    m.step();
    expect(sregs[DS]).toBe(0x710);
    expect(regs[AX] & 0xff).toBe(5);
    expect(run(m)).toBe('exit');
  });

  it('is the same after reset', () => {
    const m = load(PROGRAM);
    run(m);
    m.reset();
    expect(m.mem.read16(0x712, 1)).toBe(0x710);
    expect(run(m)).toBe('exit');
  });

  it('PUSH DS, 0 and a far RET return to DOS', () => {
    expect(run(load('code segment\nmain proc far\npush ds\nmov ax, 0\npush ax\nret\nmain endp\ncode ends\nend main'))).toBe('exit');
  });

  it('source lines and break points work in every segment', () => {
    const m = load(PROGRAM);
    expect(m.currentSourceLine()).toBe(9);
    expect(m.addressOfLine(11)).toBe(0x7125);
    expect(m.sourceLineAt(0x7101)).toBe(3);
    m.breakpoints.add(m.addressOfLine(11)!);
    expect(m.run(100).breakpoint).toBe(true);
    expect(m.currentSourceLine()).toBe(11);
  });

  it('typed names use the segment they are declared in, before DS is loaded', () => {
    const session = new EmulatorSession();
    session.load(assemble(PROGRAM), 'prog.asm');
    const m = session.machine;
    expect(parseAddress('w', m)).toEqual({ segment: 0x710, offset: 1 });
    expect(parseAddress('[w+1]', m)).toEqual({ segment: 0x710, offset: 2 });
    expect(parseAddress('stk:4', m)).toEqual({ segment: 0x711, offset: 4 });
    expect(parseAddress('100', m)).toEqual({ segment: 0x700, offset: 0x100 });
    const ctx: DebugContext = { session };
    expect(runDebugCommand(ctx, 'd w l 2')).toMatch(/0710:0001|0710:0000/);
  });
});

describe('several code segments (EMU8086 4.08 refuses these calls or assembles a wrong near jump)', () => {
  it('CALL reaches a FAR procedure and JMP FAR PTR a label in another segment', () => {
    const m = load(`code segment
start: call f
call far ptr g
jmp far ptr fin
back: mov bx, 1
code ends
other segment
f proc far
mov bx, 7
ret
f endp
g: inc bx
retf
fin: mov ax, 4c00h
int 21h
other ends
end start`);
    expect(run(m)).toBe('exit');
    expect(m.cpu.regs[BX]).toBe(8);
  });

  it('DD of a label is a far pointer, and segments in data are relocated', () => {
    const m = load(`data segment
p dd f
s dw data, 2 dup(code)
data ends
code segment
start: mov ax, data
mov ds, ax
call p
mov ax, s
mov bx, s[4]
mov cx, cs
hlt
f: retf
code ends
end start`);
    expect(run(m)).toBe('halt');
    expect([m.cpu.regs[AX], m.cpu.regs[BX], m.cpu.regs[CX]]).toEqual([0x710, 0x711, 0x711]);
  });

  it('a segment address always takes a full word, so that it can be relocated', () => {
    const m = load('data segment\na dw 0\ndata ends\ncode segment\ns: push data\npop bx\nadd cx, data\nsub cx, 0\nhlt\ncode ends\nend s');
    const size = m.cpu.regs[CX];
    run(m);
    expect([m.cpu.regs[BX], m.cpu.regs[CX]]).toEqual([0x710, 0x710 + size]);
  });

  it('near jumps and calls to another segment are errors', () => {
    const src = (op: string) => `a segment\ns: ${op}\na ends\nb segment\nt: nop\nb ends\nend s`;
    expect(errors(src('jmp t'))).toEqual(['2: the target of JMP is in segment B; use JMP FAR PTR']);
    expect(errors(src('call t'))).toEqual(['2: the target of CALL is in segment B; use CALL FAR PTR']);
    expect(errors(src('jz t'))).toEqual(['2: the target of JZ is in segment B and only JMP and CALL can reach another segment']);
  });

  it('ORG leaves a gap inside its segment', () => {
    const r = assemble('d segment\ndb 1\norg 10h\na db 2\nd ends\nc segment\ns: mov al, a\nc ends\nend s');
    expect(r.ok).toBe(true);
    expect([r.bytes[0], r.bytes[0x10], r.bytes[0x20]]).toEqual([1, 2, 0xa0]);
    expect(r.exe).toMatchObject({ cs: 2, ip: 0 });
  });
});

describe('messages', () => {
  it('names the problem', () => {
    expect(errors('d segment\nd ends\nd segment\nd ends')[0]).toMatch(/^3: duplicate declaration of: d/);
    expect(errors('d segment\nx ends')).toEqual(['2: mismatched: x ENDS']);
    expect(errors('ends')).toEqual(['1: ENDS without matching SEGMENT']);
    expect(errors('d segment\na db 1\nd ends\nc segment\ns: mov ds, d\nc ends\nend s')[0]).toMatch(/^5: .*segment register/);
    expect(errors('d segment\na db 1\nd ends\nc segment\ns: mov al, d\nc ends\nend s')[0]).toMatch(/^5: .*16 bits/);
    expect(errors('.model small\n.code\ns: mov ax, @data\nend s')).toEqual(['3: @DATA: there is no .DATA segment']);
    expect(errors('#make_exe#\norg 100h\nret')[0]).toMatch(/^1: EXE file not built: ORG 100h/);
    expect(errors('c segment\ns: nop\nc ends\nend 5')[0]).toMatch(/^4: wrong entry point!/);
  });

  it('a COM program has one segment', () => {
    expect(errors('c segment\norg 100h\ns: ret\nc ends\nd segment\na db 1\nd ends\nend s')[0]).toMatch(/^5: a COM program has one segment/);
    expect(errors('c segment\norg 100h\ns: mov ax, c\nret\nc ends\nend s')[0]).toMatch(/^3: the address of segment 'C' is not known in a COM program/);
  });

  it('segments without an END label give a BIN program and a warning', () => {
    const r = assemble('c segment\nnop\nc ends');
    expect([r.ok, r.outputType]).toEqual([true, 'bin']);
    expect(r.diagnostics[0]).toMatchObject({ severity: 'warning', line: 1 });
  });
});

describe('EXE files', () => {
  it('reads back what it writes, also with a relocation table longer than one page', () => {
    for (const n of [1, 300]) {
      const r = assemble(`d segment\na db 1\nd ends\nc segment\ns: ${'mov ax, d\n'.repeat(n)}c ends\nend s`);
      const file = buildExe(r.bytes, r.exe!);
      expect(r.exe!.relocations).toHaveLength(n);
      expect(parseExe(file)).toEqual({ image: r.bytes, exe: r.exe });
    }
  });

  it('rejects other files', () => {
    const file = buildExe(new Uint8Array([0x90]), { cs: 0, ip: 0, ss: 0, sp: 0, relocations: [] });
    expect(() => parseExe(new Uint8Array(100))).toThrow(/not an EXE/);
    expect(() => parseExe(file.slice(0, 512))).toThrow(/damaged/);
    const bad = file.slice();
    bad[6] = 200;
    expect(() => parseExe(bad)).toThrow(/relocation table/);
    const windows = new Uint8Array(0x200);
    windows.set([0x4d, 0x5a]);
    windows[0x18] = 0x40;
    windows[0x3c] = 0x80;
    windows.set([0x50, 0x45], 0x80);
    expect(() => parseExe(windows)).toThrow(/Windows/);
  });
});
