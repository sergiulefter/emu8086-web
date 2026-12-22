import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { EmulatorSession, type Scheduler, type SessionEvent } from '../../src/debug/session';
import { Machine } from '../../src/debug/machine';
import { AX, BX, CX, DX } from '../../src/cpu/cpu';

function program(code: string) {
  const r = assemble(`org 100h\n${code}`);
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return r;
}

function load(code: string): Machine {
  const m = new Machine();
  m.load(program(code), 'mouse.asm');
  return m;
}

const regs = (m: Machine) => [AX, BX, CX, DX].map((r) => m.cpu.regs[r]);

// Return values and coordinate ranges were compared with EMU8086 4.08.
describe('INT 33h mouse services', () => {
  it('function 0 reports a mouse with two buttons and keeps the position', () => {
    const m = load('mov ax, 0\nint 33h\nmov si, ax\nmov di, bx\nmov ax, 3\nint 33h\nhlt');
    m.env.mouse.move(0.5, 0.5, 0);
    expect(m.run(1000).stop?.reason).toBe('halt');
    expect([m.cpu.regs[6], m.cpu.regs[7]]).toEqual([0xffff, 2]);
    expect(regs(m)).toEqual([3, 0, 320, 100]);
  });

  it('function 3 works without a reset and starts at 0,0', () => {
    const m = load('mov ax, 3\nmov bx, 7777h\nmov cx, 7777h\nmov dx, 7777h\nint 33h\nhlt');
    m.run(1000);
    expect(regs(m)).toEqual([3, 0, 0, 0]);
  });

  it('functions 1 and 2 change no register', () => {
    const m = load('mov bx, 1111h\nmov cx, 2222h\nmov dx, 3333h\nmov ax, 1\nint 33h\nmov ax, 2\nint 33h\nhlt');
    expect(m.run(1000).stop?.reason).toBe('halt');
    expect(regs(m)).toEqual([2, 0x1111, 0x2222, 0x3333]);
  });

  it.each([
    ['80 columns', 3, [639, 199], [320, 100]],
    ['40 columns', 1, [319, 199], [160, 100]],
    ['mode 13h', 0x13, [638, 199], [320, 100]],
  ])('coordinates in %s', (_name, mode, corner, middle) => {
    const m = load(`mov ax, ${mode}\nint 10h\nhlt`);
    m.run(1000);
    const at = (u: number, v: number) => {
      m.env.mouse.move(u, v, 0);
      return [m.env.mouse.x, m.env.mouse.y];
    };
    expect(at(0, 0)).toEqual([0, 0]);
    expect(at(0.5, 0.5)).toEqual(middle);
    expect(at(0.9999, 0.9999)).toEqual(corner);
    expect(at(1.7, 3)).toEqual(corner); // outside the picture: the nearest edge
    expect(at(-1, -0.2)).toEqual([0, 0]);
  });

  it('reports the left and right buttons only', () => {
    const m = load('mov ax, 3\nint 33h\nhlt');
    m.env.mouse.move(0, 0, 7);
    m.run(1000);
    expect(m.cpu.regs[BX]).toBe(3);
  });

  it('other functions stop with a message', () => {
    const stop = load('mov ax, 0Ch\nint 33h\nhlt').run(1000).stop;
    expect(stop?.reason).toBe('unsupported');
    expect(stop?.message).toMatch(/INT 33h function 000Ch is not supported/);
  });

  it('step back restores the registers of a read, not the pointer; reset clears the pointer', () => {
    const m = load('mov ax, 3\nint 33h\nhlt');
    m.env.mouse.move(0.5, 0.5, 1);
    m.run(1000);
    while (m.cpu.instructionCount > 1) m.stepBack();
    expect(regs(m)).toEqual([3, 0, m.program!.result.bytes.length, 0]);
    expect(m.env.mouse.buttons).toBe(1);
    m.reset();
    expect([m.env.mouse.x, m.env.mouse.y, m.env.mouse.buttons]).toEqual([0, 0, 0]);
  });
});

describe('the instruction limit of a Run', () => {
  /** Runs ticks by hand; time stands still, so a batch ends only at its instruction limit. */
  function session(code: string, limit: number) {
    let next: (() => void) | null = null;
    const scheduler: Scheduler = { schedule: (fn) => { next = fn; return 1; }, cancel: () => { next = null; }, now: () => 0 };
    const s = new EmulatorSession(scheduler);
    const events: SessionEvent[] = [];
    s.onEvent((e) => events.push(e));
    s.instructionLimit = limit;
    s.load(program(code), 'limit.asm');
    s.start();
    const tick = () => { const fn = next; next = null; fn?.(); };
    return { s, events, tick };
  }

  it('starts again whenever the program reads the mouse', () => {
    const { s, events, tick } = session('next: mov ax, 3\nint 33h\njmp next', 100);
    for (let i = 0; i < 20; i++) tick();
    expect(s.running).toBe(true);
    expect(s.runCount).toBeGreaterThan(1000);
    expect(events).toEqual([]);
  });

  it('still ends a loop that stopped reading it', () => {
    const { s, events, tick } = session('mov ax, 3\nint 33h\nnext: jmp next', 100);
    for (let i = 0; i < 20; i++) tick();
    expect(s.running).toBe(false);
    expect(events.map((e) => e.kind)).toEqual(['limit']);
  });
});
