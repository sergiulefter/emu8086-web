/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * VGA graphics mode 13h: 320x200 pixels, 256 colours, one page.
 *
 * Like the text mode, the picture lives in emulated RAM and nowhere else: one byte per pixel at
 * A000:0000, row by row, so the pixel at (x, y) is the byte at offset `y * 320 + x`. The screen
 * window and INT 10h/0Ch/0Dh read and write the same bytes the CPU writes, and Step Back reverses
 * them like any other memory write (docs/adr/ADR-007-vga-mode-13h.md). Characters are painted into
 * the picture by mode13text.ts.
 *
 * The behaviour follows a real VGA. It is covered by tests/integration/graphics.test.ts and
 * tests/e2e/graphics.spec.ts and was verified visually (docs/VERIFICATION_REPORT.md, v2.1.0).
 */
import type { Memory } from '../../cpu/memory';
import {
  BDA, BDA_ACTIVE_PAGE, BDA_COLUMNS, BDA_CURSOR_POS, BDA_PAGE_SIZE, BDA_PAGE_START, BDA_ROWS_MINUS_ONE, BDA_VIDEO_MODE,
  PAGE_SIZE, VIDEO_BASE,
} from './textmode';

export const MODE_13H = 0x13;
export const GRAPHICS_BASE = 0xa0000;
export const GRAPHICS_WIDTH = 320;
export const GRAPHICS_HEIGHT = 200;
/** Bytes of video memory that are visible in mode 13h (the segment's last 1536 bytes are off screen). */
export const GRAPHICS_SIZE = GRAPHICS_WIDTH * GRAPHICS_HEIGHT;

/**
 * The palette a VGA loads when mode 13h is set, as 6-bit red, green, blue triples (the DAC's own
 * range, 0-63): the 16 text colours, 16 greys, then 24 hues at three saturations and three
 * brightness levels, and 8 black entries.
 */
export const VGA_DAC: Uint8Array = (() => {
  const dac = new Uint8Array(256 * 3);
  let n = 0;
  const add = (r: number, g: number, b: number) => {
    dac[n++] = r;
    dac[n++] = g;
    dac[n++] = b;
  };
  // 0-15: the CGA/EGA colours (6 is brown, not dark yellow)
  for (let i = 0; i < 16; i++) {
    const high = i & 8 ? 0x15 : 0;
    if (i === 6) add(0x2a, 0x15, 0x00);
    else add((i & 4 ? 0x2a : 0) + high, (i & 2 ? 0x2a : 0) + high, (i & 1 ? 0x2a : 0) + high);
  }
  // 16-31: grey ramp
  for (const v of [0, 5, 8, 11, 14, 17, 20, 24, 28, 32, 36, 40, 45, 50, 56, 63]) add(v, v, v);
  // 32-247: blue -> magenta -> red -> yellow -> green -> cyan -> blue, 24 steps per ramp
  const ramps = [
    [0, 16, 31, 47, 63], [31, 39, 47, 55, 63], [45, 49, 54, 58, 63],
    [0, 7, 14, 21, 28], [14, 17, 21, 24, 28], [20, 22, 24, 26, 28],
    [0, 4, 8, 12, 16], [8, 10, 12, 14, 16], [11, 12, 13, 15, 16],
  ];
  for (const r of ramps) {
    const lo = r[0];
    const hi = r[4];
    for (let i = 0; i < 4; i++) add(r[i], lo, hi);
    for (let i = 0; i < 4; i++) add(hi, lo, r[4 - i]);
    for (let i = 0; i < 4; i++) add(hi, r[i], lo);
    for (let i = 0; i < 4; i++) add(r[4 - i], hi, lo);
    for (let i = 0; i < 4; i++) add(lo, hi, r[i]);
    for (let i = 0; i < 4; i++) add(lo, r[4 - i], hi);
  }
  // 248-255 stay black
  return dac;
})();

/** The same palette as 8-bit red, green, blue triples for drawing (a 6-bit 3Fh becomes FFh). */
export const VGA_RGB: Uint8Array = VGA_DAC.map((v) => (v << 2) | (v >> 4));

/** CSS colour of a palette entry, e.g. `#AA5500` for colour 6. */
export function paletteColor(index: number): string {
  const i = (index & 0xff) * 3;
  const hex = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
  return `#${hex(VGA_RGB[i])}${hex(VGA_RGB[i + 1])}${hex(VGA_RGB[i + 2])}`;
}

/** True while the BIOS data area says the video mode is 13h. */
export function isMode13(mem: Memory): boolean {
  return mem.read8(BDA + BDA_VIDEO_MODE) === MODE_13H;
}

/**
 * INT 10h AH=00h, AL=13h: records the mode in the BIOS data area (40x25 character cells, one
 * page, cursor at the top left) and clears the picture to colour 0. Text memory at B800h is
 * left alone.
 */
export function setMode13(mem: Memory): void {
  const w16 = (offset: number, v: number) => {
    mem.write8(BDA + offset, v & 0xff);
    mem.write8(BDA + offset + 1, v >> 8);
  };
  mem.write8(BDA + BDA_VIDEO_MODE, MODE_13H);
  w16(BDA_COLUMNS, 40);
  w16(BDA_PAGE_SIZE, 0x2000);
  w16(BDA_PAGE_START, 0);
  mem.write8(BDA + BDA_ROWS_MINUS_ONE, 24);
  mem.write8(BDA + BDA_ACTIVE_PAGE, 0);
  for (let p = 0; p < 8; p++) w16(BDA_CURSOR_POS + p * 2, 0);
  clearGraphics(mem);
}

/** The memory the screen window is showing: the picture in mode 13h, the 8 text pages otherwise. */
export function displayedRange(mem: Memory): [low: number, high: number] {
  return isMode13(mem) ? [GRAPHICS_BASE, GRAPHICS_BASE + GRAPHICS_SIZE - 1] : [VIDEO_BASE, VIDEO_BASE + 8 * PAGE_SIZE - 1];
}

/** Sets every visible pixel to colour 0. */
export function clearGraphics(mem: Memory): void {
  for (let a = GRAPHICS_BASE; a < GRAPHICS_BASE + GRAPHICS_SIZE; a++) mem.write8(a, 0);
}

/**
 * Address of the pixel byte for INT 10h/0Ch and 0Dh. As on a real VGA BIOS the offset is
 * `row * 320 + column` in 16-bit arithmetic with no range check, so a column past 319 continues
 * on the next row and a row past 199 lands in the part of the segment that is not displayed.
 */
export function pixelAddress(x: number, y: number): number {
  return GRAPHICS_BASE + (((y & 0xffff) * GRAPHICS_WIDTH + (x & 0xffff)) & 0xffff);
}

export function putPixel(mem: Memory, x: number, y: number, color: number): void {
  mem.write8(pixelAddress(x, y), color);
}

export function getPixel(mem: Memory, x: number, y: number): number {
  return mem.read8(pixelAddress(x, y));
}

/** Converts the 64000 pixel bytes to RGBA (the layout of a canvas `ImageData`), fully opaque. */
export function renderMode13(bytes: Uint8Array, rgba: Uint8ClampedArray | Uint8Array): void {
  for (let i = 0, o = 0; i < GRAPHICS_SIZE; i++, o += 4) {
    const c = bytes[GRAPHICS_BASE + i] * 3;
    rgba[o] = VGA_RGB[c];
    rgba[o + 1] = VGA_RGB[c + 1];
    rgba[o + 2] = VGA_RGB[c + 2];
    rgba[o + 3] = 255;
  }
}
