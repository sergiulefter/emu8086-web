// Every fixtures/emu8086/*.asm was compiled by the real EMU8086 4.08; NAME.emu8086.com (.bin, .exe) is the executable
// it produced. Our assembler must reproduce each one byte for byte. Add a pair to cover a new behaviour.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assemble } from '../../src/assembler/assembler';
import { buildExe } from '../../src/assembler/exe';
import { AX, BX, CX, DX } from '../../src/cpu/cpu';
import { Machine } from '../../src/debug/machine';

const dir = join(process.cwd(), 'fixtures/emu8086');
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

describe('far LOOP and JCXZ replacements run like the short instructions', () => {
  it('LOOP repeats CX times and JCXZ jumps only when CX is 0', () => {
    const r = assemble([
      'org 100h', 'mov cx, 3', 'mov ax, 0', 'again: inc ax', 'db 200 dup(90h)', 'loop again',
      'jcxz zero', 'mov bx, 1', 'zero: mov cx, 1', 'jcxz again', 'jcxz last', 'mov dx, 7', 'ret', 'db 200 dup(90h)', 'last: mov dx, 9', 'ret',
    ].join('\n'));
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const m = new Machine();
    m.load(r, 'far.asm');
    let stop = null;
    for (let i = 0; i < 2000 && !stop; i++) stop = m.step().stop;
    expect(stop?.reason).toBe('exit');
    expect([m.cpu.regs[AX], m.cpu.regs[BX], m.cpu.regs[CX], m.cpu.regs[DX]]).toEqual([3, 0, 1, 7]);
  });
});

describe('byte-for-byte with EMU8086 4.08', () => {
  const names = readdirSync(dir).filter((f) => f.endsWith('.asm')).map((f) => f.slice(0, -4));
  it('has fixtures', () => expect(names.length).toBeGreaterThan(0));
  for (const name of names) {
    it(name, () => {
      const r = assemble(readFileSync(join(dir, `${name}.asm`), 'utf8'));
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const type = ['com', 'bin', 'exe'].find((t) => existsSync(join(dir, `${name}.emu8086.${t}`)));
      expect(r.outputType).toBe(type);
      expect(hex(r.exe ? buildExe(r.bytes, r.exe) : r.bytes)).toBe(hex(readFileSync(join(dir, `${name}.emu8086.${type}`))));
    });
  }
});
