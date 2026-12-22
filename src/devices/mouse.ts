/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * The mouse behind INT 33h.
 *
 * The screen window reports where the pointer is over the picture and which buttons are down; the program
 * reads the latest state with function 3. Like typed keys these are external events, so Step Back restores
 * the registers a read returned but not the pointer. The coordinates were compared with EMU8086 4.08.
 */
import type { Memory } from '../cpu/memory';
import { GRAPHICS_WIDTH, isMode13 } from './vga/mode13';
import { BDA, BDA_COLUMNS } from './vga/textmode';

/** Buttons reported by function 0: left and right. */
export const MOUSE_BUTTONS = 2;
const MOUSE_HEIGHT = 200;

export class Mouse {
  /** Position in the units INT 33h returns. */
  x = 0;
  y = 0;
  /** Bit 0 = left button, bit 1 = right button. */
  buttons = 0;
  /** Number of times the program has read the state; 0 until it uses the mouse. */
  reads = 0;

  constructor(private readonly mem: Memory) {}

  reset(): void {
    this.x = this.y = this.buttons = this.reads = 0;
  }

  /**
   * Records the pointer. `u` and `v` are its position as a fraction (0-1) of the picture's width and height;
   * outside the picture it stays at the nearest edge. In mode 13h the column counts double (0-638), in text
   * modes a character cell is 8 units wide (0-639, or 0-319 with 40 columns). The row is always 0-199.
   */
  move(u: number, v: number, buttons: number): void {
    const at = (f: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(f * size)));
    const columns = this.mem.read8(BDA + BDA_COLUMNS) || 80;
    this.x = isMode13(this.mem) ? at(u, GRAPHICS_WIDTH) * 2 : at(u, columns * 8);
    this.y = at(v, MOUSE_HEIGHT);
    this.buttons = buttons & 3;
  }
}
