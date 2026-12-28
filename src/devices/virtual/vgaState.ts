/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';

/** Input status register of a VGA card; bit 3 is 1 during the vertical retrace. */
export const VGA_STATE_PORT = 0x3da;
/** Milliseconds between two changes. */
export const VGA_STATE_MS = 1000;

/**
 * EMU8086 4.08's VGA_STATE.exe: sets port 3DAh to 0 and 255 in turn, so that programs which wait for the vertical
 * retrace of the screen go on. The first change, to 0, comes after one second.
 */
export class VgaState {
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(ports: Ports) {
    let next = 0;
    this.timer = setInterval(() => {
      ports.set(VGA_STATE_PORT, next, false);
      next = 255 - next;
    }, VGA_STATE_MS);
  }

  close(): void {
    clearInterval(this.timer);
  }
}
