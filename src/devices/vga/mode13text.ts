/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * Characters in video mode 13h: 40x25 cells of 8x8 pixels, painted into the picture at A000h.
 *
 * There is no text memory in this mode. A character is 64 pixel writes, background included, and
 * reading one back (INT 10h/08h) compares the pixels with the character set, as a VGA BIOS does.
 * Positions, colours, tabs and line wrapping were compared with EMU8086 4.08. Scrolling follows a VGA
 * BIOS, because EMU8086 does not scroll the picture (docs/adr/ADR-007-vga-mode-13h.md).
 */
import { CP437, TextScreen, type Cell } from './textmode';
import { FONT_8X8 } from './font8x8';
import { GRAPHICS_BASE, GRAPHICS_WIDTH, clearGraphics } from './mode13';

const CELL = 8;

export class GraphicsTextScreen extends TextScreen {
  /** A tab moves the cursor and leaves the picture alone. */
  protected override readonly tabPaints = false;

  /** Paints one cell. Without an attribute the character is colour 7 on colour 0. There is one page. */
  override putChar(row: number, col: number, ch: number, _page?: number, attr = 0x07): void {
    if (row >= this.rows || col >= this.columns) return;
    const top = this.cellPixel(row, col);
    for (let y = 0; y < CELL; y++) {
      const bits = FONT_8X8[ch * CELL + y];
      for (let x = 0; x < CELL; x++) {
        this.mem.write8(top + y * GRAPHICS_WIDTH + x, bits & (0x80 >> x) ? attr & 0x0f : attr >> 4);
      }
    }
  }

  /**
   * Recognises the character in a cell: every pixel that is not colour 0 counts as foreground. The first
   * match wins, so an empty cell reads as character 0, and so does a cell that holds no character.
   */
  override getCell(row: number, col: number): Cell {
    const top = this.cellPixel(row, col);
    const bits: number[] = [];
    for (let y = 0; y < CELL; y++) {
      let b = 0;
      for (let x = 0; x < CELL; x++) if (this.mem.read8(top + y * GRAPHICS_WIDTH + x)) b |= 0x80 >> x;
      bits.push(b);
    }
    let char = 0;
    for (let c = 0; c < 256; c++) {
      if (bits.every((b, y) => b === FONT_8X8[c * CELL + y])) { char = c; break; }
    }
    return { char, attr: 0x07, glyph: CP437[char], fg: 7, bg: 0 };
  }

  override clearPage(): void {
    clearGraphics(this.mem);
    this.setCursor(0, 0);
  }

  /** Moves whole character rows of pixels. `color` is the colour number of the emptied pixels. */
  override scroll(up: boolean, lines: number, color: number, top: number, left: number, bottom: number, right: number): void {
    bottom = Math.min(bottom, this.rows - 1);
    right = Math.min(right, this.columns - 1);
    if (top > bottom || left > right) return;
    const height = (bottom - top + 1) * CELL;
    const width = (right - left + 1) * CELL;
    const shift = lines === 0 ? height : Math.min(lines * CELL, height);
    const first = this.cellPixel(top, left);
    for (let i = 0; i < height; i++) {
      const y = up ? i : height - 1 - i; // copy away from the source, so no row is overwritten before it moves
      const from = up ? y + shift : y - shift;
      const dst = first + y * GRAPHICS_WIDTH;
      const src = from >= 0 && from < height ? first + from * GRAPHICS_WIDTH : -1;
      for (let x = 0; x < width; x++) this.mem.write8(dst + x, src < 0 ? color : this.mem.read8(src + x));
    }
  }

  /** Teletype output scrolls in colour 0. */
  protected override blankAttr(): number {
    return 0;
  }

  private cellPixel(row: number, col: number): number {
    return GRAPHICS_BASE + (row * GRAPHICS_WIDTH + col) * CELL;
  }
}
