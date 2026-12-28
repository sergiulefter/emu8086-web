// IN and OUT compared with EMU8086 4.08: this program was run there and the ports were read from its c:\emu8086.io.
import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

function load(source: string, m = new Machine()): Machine {
  const r = assemble(source);
  expect(r.diagnostics).toEqual([]);
  m.load(r, 'ports.asm');
  return m;
}

function run(m: Machine): Machine {
  for (let i = 0; i < 1000 && !m.stopEvent; i++) m.step();
  expect(m.stopEvent?.reason).toBe('halt');
  return m;
}

const at = (m: Machine, ...ports: number[]) => ports.map((p) => m.ports.read8(p));

describe('I/O ports', () => {
  it('keep the last value written, as in EMU8086', () => {
    const m = run(load(`#make_bin#
in al, 200
out 201, al
mov al, 5Ah
out 200, al
in al, 200
out 202, al
mov ax, 1234h
out 210, ax
in al, 211
out 203, al
in ax, 210
out 212, ax
mov dx, 1000h
mov al, 77h
out dx, al
in al, dx
out 204, al
in al, 60h
out 205, al
hlt`));
    expect(at(m, 200, 201, 202, 203, 204, 205)).toEqual([0x5a, 0, 0x5a, 0x12, 0x77, 0]);
    expect(at(m, 210, 211, 212, 213, 0x1000)).toEqual([0x34, 0x12, 0x34, 0x12, 0x77]);
    expect(m.log).toContain('OUT port D2h, 1234h (word)');
    expect(m.log).toContain('IN AL, port D3h: 12h');
  });

  it('are restored by step back and kept by reset and by the next program', () => {
    const m = load('#make_bin#\nmov al, 11h\nout 200, al\nmov al, 22h\nout 200, al\nin al, 200\nhlt');
    m.step();
    m.step();
    expect(at(m, 200)).toEqual([0x11]);
    m.step();
    m.step();
    expect(at(m, 200)).toEqual([0x22]);
    m.stepBack();
    m.stepBack();
    expect(at(m, 200)).toEqual([0x11]);
    m.stepBack();
    expect(at(m, 200)).toEqual([0]);
    run(m);
    m.reset();
    expect(at(m, 200)).toEqual([0x22]);
    load('#make_bin#\nin al, 200\nhlt', m);
    run(m);
    expect(m.cpu.regs[0] & 0xff).toBe(0x22);
  });

  it('a word written to the last port continues at port 0', () => {
    const m = run(load('#make_bin#\nmov dx, 0FFFFh\nmov ax, 1234h\nout dx, ax\nin ax, dx\nhlt'));
    expect(at(m, 0xffff, 0)).toEqual([0x34, 0x12]);
    expect(m.cpu.regs[0]).toBe(0x1234);
  });
});
