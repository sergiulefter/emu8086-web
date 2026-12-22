import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';
import { AX, CX, DX } from '../../src/cpu/cpu';
import { FONT_8X8 } from '../../src/devices/vga/font8x8';
import { GRAPHICS_BASE, GRAPHICS_SIZE } from '../../src/devices/vga/mode13';

function load(code: string): Machine {
  const r = assemble(`org 100h\nmov ax, 13h\nint 10h\n${code}\nhlt\nmsg db 'Hi 5$'\ntwo db 'A', 1Eh, 'B', 2Ch\nbuf db 5, 0, 6 dup(0)`);
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const m = new Machine();
  m.load(r, 'text13.asm');
  return m;
}

function run(code: string, keys: number[] = []): Machine {
  const m = load(code);
  for (const k of keys) m.env.pushKey(k, 0);
  expect(m.run(2_000_000).stop?.reason).toBe('halt');
  return m;
}

/** The 64 pixels of a character cell. */
function cell(m: Machine, row: number, col: number): number[] {
  const out: number[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out.push(m.mem.read8(GRAPHICS_BASE + (row * 8 + y) * 320 + col * 8 + x));
  return out;
}

/** What a cell must hold for a character in the given colours. */
function glyph(ch: string | number, fg = 7, bg = 0): number[] {
  const c = typeof ch === 'string' ? ch.charCodeAt(0) : ch;
  return Array.from({ length: 64 }, (_, i) => (FONT_8X8[c * 8 + (i >> 3)] & (0x80 >> (i & 7)) ? fg : bg));
}

const cursor = (m: Machine) => m.env.screen.getCursor(0);
const at = (row: number, col: number) => `mov ah, 02h\nmov bh, 0\nmov dh, ${row}\nmov dl, ${col}\nint 10h\n`;

// Colours, positions and cursor movement were compared with EMU8086 4.08 pixel for pixel.
describe('characters in video mode 13h', () => {
  it('uses the IBM 8x8 character set', () => {
    expect(FONT_8X8.length).toBe(2048);
    expect([...FONT_8X8.subarray(0x41 * 8, 0x42 * 8)]).toEqual([0x30, 0x78, 0xcc, 0xcc, 0xfc, 0xcc, 0xcc, 0x00]);
    expect([...FONT_8X8.subarray(0xdb * 8, 0xdc * 8)]).toEqual(new Array(8).fill(0xff));
  });

  it.each([
    ['INT 10h/0Eh', 'mov ax, 0E41h\nmov bx, 14\nint 10h', 'A'],
    ['INT 21h/02h', "mov ah, 02h\nmov dl, 'B'\nint 21h", 'B'],
    ['INT 21h/06h', "mov ah, 06h\nmov dl, 'C'\nint 21h", 'C'],
    ['INT 21h/01h (echo)', 'mov ah, 01h\nint 21h', 'k'],
  ])('%s draws in colour 7 on 0 and moves the cursor', (_name, code, ch) => {
    const m = run(code, [0x6b]);
    expect(cell(m, 0, 0)).toEqual(glyph(ch));
    expect(cursor(m)).toEqual({ row: 0, col: 1 });
  });

  it('INT 21h/09h draws a string and leaves text memory alone', () => {
    const m = load('mov ah, 09h\nmov dx, offset msg\nint 21h');
    const before = m.mem.bytes.slice(0xb8000, 0xc0000);
    m.run(100_000);
    expect(m.env.screen.text()).toBe('Hi 5');
    expect(cell(m, 0, 3)).toEqual(glyph('5'));
    expect(m.mem.bytes.slice(0xb8000, 0xc0000)).toEqual(before);
  });

  it('INT 10h/09h takes both colours from BL, repaints the whole cell and keeps the cursor', () => {
    const m = run(`${at(2, 38)}mov ax, 0958h\nmov bx, 0001h\nmov cx, 1\nint 10h\nmov ax, 0941h\nmov bx, 0084h\nmov cx, 3\nint 10h`);
    expect(cell(m, 2, 38)).toEqual(glyph('A', 4, 8));
    expect(cell(m, 2, 39)).toEqual(glyph('A', 4, 8));
    expect(cell(m, 3, 0)).toEqual(glyph('A', 4, 8)); // continues on the next row
    expect(cursor(m)).toEqual({ row: 2, col: 38 });
  });

  it('INT 10h/0Ah ignores BL', () => {
    expect(cell(run('mov ax, 0A41h\nmov bx, 4\nmov cx, 1\nint 10h'), 0, 0)).toEqual(glyph('A'));
  });

  it('INT 10h/13h draws a string with one colour or a colour per character', () => {
    const string = (al: number, count: number) =>
      `mov ax, 13${al.toString(16).padStart(2, '0')}h\nmov bx, 000Ch\nmov cx, ${count}\nmov dx, 0305h\nmov bp, offset ${al & 2 ? 'two' : 'msg'}\nint 10h`;
    const one = run(string(1, 2));
    expect([cell(one, 3, 5), cell(one, 3, 6)]).toEqual([glyph('H', 12), glyph('i', 12)]);
    expect(cursor(one)).toEqual({ row: 3, col: 7 });
    const each = run(string(3, 2));
    expect([cell(each, 3, 5), cell(each, 3, 6)]).toEqual([glyph('A', 14, 1), glyph('B', 12, 2)]);
    expect(cursor(run(string(0, 2)))).toEqual({ row: 0, col: 0 });
  });

  it('a tab moves the cursor without painting; backspace, CR and LF move it as in text mode', () => {
    const m = run("mov ax, 0958h\nmov bx, 7\nmov cx, 3\nint 10h\nmov ax, 0E09h\nint 10h\nmov ax, 0E08h\nint 10h");
    expect(cell(m, 0, 2)).toEqual(glyph('X'));
    expect(cursor(m)).toEqual({ row: 0, col: 7 });
    expect(cursor(run(`${at(4, 9)}mov ax, 0E0Dh\nint 10h\nmov ax, 0E0Ah\nint 10h`))).toEqual({ row: 5, col: 0 });
  });

  it('INT 10h/08h recognises the character in a cell', () => {
    const read = (code: string) => run(`${code}\nmov ah, 08h\nmov bh, 0\nint 10h`).cpu.regs[AX];
    expect(read('mov ax, 0951h\nmov bx, 0Eh\nmov cx, 1\nint 10h')).toBe(0x0751);
    expect(read('')).toBe(0x0700);
    expect(read('mov ax, 0C05h\nmov cx, 3\nmov dx, 2\nint 10h')).toBe(0x0700); // a lone pixel is no character
  });

  it('scrolls the picture at the bottom of the screen', () => {
    const m = run(`${at(23, 0)}mov ax, 0E41h\nint 10h\n${at(24, 39)}mov ax, 0E42h\nint 10h`);
    expect(cell(m, 22, 0)).toEqual(glyph('A'));
    expect(cell(m, 23, 39)).toEqual(glyph('B'));
    expect(cell(m, 24, 39)).toEqual(new Array(64).fill(0));
    expect(cursor(m)).toEqual({ row: 24, col: 0 });
  });

  it('INT 10h/06h and 07h move a window of cells and fill with colour BH', () => {
    const draw = `${at(1, 1)}mov ax, 0941h\nmov bx, 7\nmov cx, 1\nint 10h\n${at(2, 1)}mov ax, 0942h\nint 10h\n`;
    const window = 'mov bh, 9\nmov cx, 0101h\nmov dx, 0202h\nint 10h';
    const up = run(`${draw}mov ax, 0601h\n${window}`);
    expect([cell(up, 1, 1), cell(up, 2, 1), cell(up, 2, 3)]).toEqual([glyph('B'), new Array(64).fill(9), new Array(64).fill(0)]);
    const down = run(`${draw}mov ax, 0701h\n${window}`);
    expect([cell(down, 1, 1), cell(down, 2, 1), cell(down, 3, 1)]).toEqual([new Array(64).fill(9), glyph('A'), new Array(64).fill(0)]);
    // the usual "clear the screen" call, written for 80 columns
    const all = run('mov ax, 0600h\nmov bh, 1\nmov cx, 0\nmov dx, 184Fh\nint 10h');
    expect(all.mem.bytes.slice(GRAPHICS_BASE, GRAPHICS_BASE + GRAPHICS_SIZE).every((b) => b === 1)).toBe(true);
    expect(all.mem.read8(GRAPHICS_BASE + GRAPHICS_SIZE)).toBe(0);
  });

  it('INT 21h/0Ah edits its line in the picture', () => {
    const m = run('mov ah, 0Ah\nmov dx, offset buf\nint 21h', [0x61, 0x62, 0x08, 0x63, 0x0d]);
    expect(m.env.screen.text()).toBe('ac');
  });

  it('a character off the screen is not drawn', () => {
    const m = run(`${at(30, 0)}mov ax, 0941h\nmov bx, 7\nmov cx, 1\nint 10h`);
    expect(m.mem.bytes.slice(GRAPHICS_BASE, GRAPHICS_BASE + 0x10000).every((b) => b === 0)).toBe(true);
  });

  it('step back removes a character', () => {
    const m = load('mov ax, 0E41h\nint 10h');
    m.run(100_000);
    while (m.cpu.regs[AX] !== 0x0e41 || cursor(m).col !== 0) expect(m.stepBack()).toBe(true);
    expect(cell(m, 0, 0)).toEqual(new Array(64).fill(0));
  });

  it('a character is reported with its registers unchanged', () => {
    const m = run('mov cx, 1234h\nmov dx, 5678h\nmov ax, 0E41h\nint 10h');
    expect([m.cpu.regs[AX], m.cpu.regs[CX], m.cpu.regs[DX]]).toEqual([0x0e41, 0x1234, 0x5678]);
  });
});
