import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';
import { AX, BX } from '../../src/cpu/cpu';
import {
  GRAPHICS_BASE, GRAPHICS_SIZE, VGA_DAC, VGA_RGB, displayedRange, isMode13, paletteColor, renderMode13,
} from '../../src/devices/vga/mode13';
import { PALETTE } from '../../src/devices/vga/textmode';
import { EXAMPLES } from '../../src/examples';

function load(source: string): Machine {
  const r = assemble(source);
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const m = new Machine();
  m.load(r, 'g.asm');
  return m;
}

/** Runs until the program stops or waits for a key; returns the stop event (null while waiting). */
function run(m: Machine, limit = 400_000) {
  for (let i = 0; i < limit; i++) {
    const o = m.step();
    if (o.stop) return o.stop;
    if (o.waiting) return null;
  }
  throw new Error('program did not stop');
}

const pixel = (m: Machine, x: number, y: number) => m.mem.read8(GRAPHICS_BASE + y * 320 + x);

describe('video mode 13h', () => {
  it('INT 10h/00h AL=13h sets the mode, clears the picture and keeps text memory', () => {
    const m = load('org 100h\nmov ax, 0B800h\nmov es, ax\nmov word ptr es:[0], 0F48h\nmov ax, 13h\nint 10h\nmov ah, 0Fh\nint 10h\nret');
    m.mem.load(GRAPHICS_BASE, [1, 2, 3]);
    m.mem.load(GRAPHICS_BASE + GRAPHICS_SIZE - 1, [9]);
    expect(isMode13(m.mem)).toBe(false);
    expect(run(m)?.reason).toBe('exit');
    expect(isMode13(m.mem)).toBe(true);
    expect(m.mem.read8(0x449)).toBe(0x13);
    expect(m.mem.read8(0x44a)).toBe(40);
    expect([...m.mem.bytes.subarray(GRAPHICS_BASE, GRAPHICS_BASE + GRAPHICS_SIZE)].every((b) => b === 0)).toBe(true);
    expect([m.mem.read8(0xb8000), m.mem.read8(0xb8001)]).toEqual([0x48, 0x0f]);
    // INT 10h/0Fh: AH = 40 columns, AL = mode 13h, BH = page 0
    expect(m.cpu.regs[AX]).toBe(0x2813);
    expect(m.cpu.regs[BX] >> 8).toBe(0);
    expect(displayedRange(m.mem)).toEqual([0xa0000, 0xaf9ff]);
  });

  it('INT 10h/0Ch writes one byte at row * 320 + column and 0Dh reads it back', () => {
    const m = load([
      'org 100h', 'mov ax, 13h', 'int 10h',
      'mov ah, 0Ch', 'mov al, 14', 'mov cx, 319', 'mov dx, 199', 'int 10h',
      'mov al, 200', 'mov cx, 5', 'mov dx, 2', 'int 10h',
      'mov ax, 0D00h', 'int 10h', 'ret',
    ].join('\n'));
    expect(run(m)?.reason).toBe('exit');
    expect(pixel(m, 319, 199)).toBe(14);
    expect(m.mem.read8(0xa0000 + 63999)).toBe(14);
    expect(pixel(m, 5, 2)).toBe(200);
    expect(m.mem.read8(0xa0000 + 645)).toBe(200);
    expect(m.cpu.regs[AX]).toBe(0x0dc8);
    expect(m.mem.bytes.subarray(GRAPHICS_BASE, GRAPHICS_BASE + GRAPHICS_SIZE).filter((b) => b !== 0).length).toBe(2);
  });

  it('a column past 319 continues on the next row, as on a real VGA BIOS (no range check)', () => {
    const m = load('org 100h\nmov ax, 13h\nint 10h\nmov ax, 0C07h\nmov cx, 320\nmov dx, 0\nint 10h\nret');
    expect(run(m)?.reason).toBe('exit');
    expect(pixel(m, 0, 1)).toBe(7);
  });

  it('direct writes to A000h are the picture', () => {
    const m = load('org 100h\nmov ax, 13h\nint 10h\nmov ax, 0A000h\nmov es, ax\nmov di, 320*100+160\nmov byte ptr es:[di], 4\nret');
    expect(run(m)?.reason).toBe('exit');
    expect(pixel(m, 160, 100)).toBe(4);
    const rgba = new Uint8Array(GRAPHICS_SIZE * 4);
    renderMode13(m.mem.bytes, rgba);
    const o = (100 * 320 + 160) * 4;
    expect([...rgba.subarray(o, o + 4)]).toEqual([0xaa, 0, 0, 255]);
    expect([...rgba.subarray(0, 4)]).toEqual([0, 0, 0, 255]);
  });

  it('step back undoes a pixel and the mode set exactly', () => {
    const m = load('org 100h\nmov ax, 13h\nint 10h\nmov ax, 0C09h\nmov cx, 3\nmov dx, 0\nint 10h\nret');
    m.mem.load(GRAPHICS_BASE + 7, [0x55]);
    while (!isMode13(m.mem)) m.step();
    expect(m.mem.read8(GRAPHICS_BASE + 7)).toBe(0);
    while (pixel(m, 3, 0) !== 9) m.step();
    m.stepBack();
    expect(pixel(m, 3, 0)).toBe(0);
    while (isMode13(m.mem)) expect(m.stepBack()).toBe(true);
    expect(m.mem.read8(0x449)).toBe(3);
    expect(m.mem.read8(0x44a)).toBe(80);
    expect(m.mem.read8(GRAPHICS_BASE + 7)).toBe(0x55);
  });

  it('INT 10h/00h AL=03h returns to text mode; reset also does', () => {
    const m = load('org 100h\nmov ax, 13h\nint 10h\nmov ax, 3\nint 10h\nmov ax, 13h\nint 10h\nret');
    while (!isMode13(m.mem)) m.step();
    while (isMode13(m.mem)) m.step();
    expect(m.env.screen.columns).toBe(80);
    expect(displayedRange(m.mem)).toEqual([0xb8000, 0xbffff]);
    expect(run(m)?.reason).toBe('exit');
    expect(isMode13(m.mem)).toBe(true);
    m.reset();
    expect(isMode13(m.mem)).toBe(false);
  });

  it('pixel services outside mode 13h stop with an explicit message', () => {
    const m = load('org 100h\nmov ah, 0Ch\nmov al, 1\nmov cx, 0\nmov dx, 0\nint 10h\nret');
    const stop = run(m);
    expect(stop?.reason).toBe('unsupported');
    expect(stop?.message).toMatch(/INT 10h function 0Ch \(put pixel\) outside video mode 13h is not supported/);
    expect(m.mem.read8(GRAPHICS_BASE)).toBe(0);
  });

  it.each([
    ['mov ah, 0Eh\nmov al, 41h\nint 10h', /INT 10h function 0Eh \(teletype output\) in video mode 13h/],
    ['mov ah, 09h\nmov al, 41h\nmov bx, 7\nmov cx, 1\nint 10h', /INT 10h function 09h \(write character\) in video mode 13h/],
    ['mov ax, 0600h\nmov bh, 7\nmov cx, 0\nmov dx, 184Fh\nint 10h', /INT 10h function 06h \(scroll\) in video mode 13h/],
    ['mov ah, 02h\nmov dl, 41h\nint 21h', /INT 21h function 02h \(write character\) in video mode 13h/],
    ['mov ah, 09h\nmov dx, offset msg\nint 21h', /INT 21h function 09h \(write string\) in video mode 13h/],
    ['mov ah, 01h\nint 21h', /INT 21h function 01h \(input with echo\) in video mode 13h/],
  ])('text output in mode 13h stops instead of writing to hidden text memory: %s', (code, message) => {
    const m = load(`org 100h\nmov ax, 13h\nint 10h\n${code}\nret\nmsg db 'hi$'`);
    m.env.pushKey(0x41, 0x1e);
    const textBefore = m.mem.bytes.slice(0xb8000, 0xc0000);
    const stop = run(m);
    expect(stop?.reason).toBe('unsupported');
    expect(stop?.message).toMatch(message);
    expect(stop?.message).toMatch(/is not supported by emu8086-web/);
    expect(m.mem.bytes.slice(0xb8000, 0xc0000)).toEqual(textBefore);
    expect(m.env.keyboardCount()).toBe(1);
  });

  it('cursor and keyboard services still work in mode 13h', () => {
    const m = load('org 100h\nmov ax, 13h\nint 10h\nmov ah, 02h\nmov bh, 0\nmov dx, 0305h\nint 10h\nmov ah, 03h\nint 10h\nmov ah, 00h\nint 16h\nret');
    expect(run(m)).toBeNull();
    m.env.pushKey(0x20, 0x39);
    expect(run(m)?.reason).toBe('exit');
    expect(m.cpu.regs[2]).toBe(0x0305);
    expect(m.cpu.regs[AX]).toBe(0x3920);
  });

  it('other graphics modes still stop', () => {
    const m = load('org 100h\nmov ax, 12h\nint 10h\nret');
    const stop = run(m);
    expect(stop?.reason).toBe('unsupported');
    expect(stop?.message).toMatch(/video mode 12h is not supported/);
  });
});

describe('default VGA palette', () => {
  it('starts with the 16 text colours', () => {
    for (let i = 0; i < 16; i++) expect(paletteColor(i)).toBe(PALETTE[i]);
  });

  it('has the grey ramp, the colour wheel and black at the end', () => {
    const dac = (i: number) => [...VGA_DAC.subarray(i * 3, i * 3 + 3)];
    expect(dac(16)).toEqual([0, 0, 0]);
    expect(dac(17)).toEqual([5, 5, 5]);
    expect(dac(31)).toEqual([63, 63, 63]);
    expect(dac(32)).toEqual([0, 0, 63]);
    expect(dac(33)).toEqual([16, 0, 63]);
    expect(dac(36)).toEqual([63, 0, 63]);
    expect(dac(40)).toEqual([63, 0, 0]);
    expect(dac(44)).toEqual([63, 63, 0]);
    expect(dac(48)).toEqual([0, 63, 0]);
    expect(dac(52)).toEqual([0, 63, 63]);
    expect(dac(55)).toEqual([0, 16, 63]);
    expect(dac(56)).toEqual([31, 31, 63]);
    expect(dac(80)).toEqual([45, 45, 63]);
    expect(dac(104)).toEqual([0, 0, 28]);
    expect(dac(176)).toEqual([0, 0, 16]);
    expect(dac(247)).toEqual([11, 12, 16]);
    for (let i = 248; i < 256; i++) expect(dac(i)).toEqual([0, 0, 0]);
    expect(VGA_RGB.length).toBe(768);
    expect(paletteColor(40)).toBe('#FF0000');
  });
});

describe('graphics examples', () => {
  const example = (fileName: string) => EXAMPLES.find((e) => e.fileName === fileName)!;

  it('pixels.asm draws the box and its diagonal, then returns to text mode after a key', () => {
    const m = load(example('pixels.asm').source);
    expect(run(m)).toBeNull();
    expect(isMode13(m.mem)).toBe(true);
    expect([pixel(m, 110, 50), pixel(m, 160, 50), pixel(m, 160, 150)]).toEqual([12, 14, 14]);
    expect([pixel(m, 110, 100), pixel(m, 210, 100)]).toEqual([10, 10]);
    expect([pixel(m, 160, 100), pixel(m, 210, 150), pixel(m, 161, 100), pixel(m, 109, 50)]).toEqual([12, 12, 0, 0]);
    m.env.pushKey(0x20, 0x39);
    expect(run(m)?.reason).toBe('exit');
    expect(isMode13(m.mem)).toBe(false);
  });

  it('colours256.asm fills a 16 x 16 grid with colours 0 to 255', () => {
    const m = load(example('colours256.asm').source);
    expect(run(m)).toBeNull();
    for (let row = 0; row < 16; row++) {
      for (let col = 0; col < 16; col++) {
        const colour = row * 16 + col;
        expect(pixel(m, col * 20, row * 12)).toBe(colour);
        expect(pixel(m, col * 20 + 19, row * 12 + 11)).toBe(colour);
      }
    }
    expect(pixel(m, 0, 192)).toBe(0);
    expect(m.cpu.instructionCount).toBeLessThan(150_000);
  });
});
