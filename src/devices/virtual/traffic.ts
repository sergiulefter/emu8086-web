/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';

export const TRAFFIC_PORT = 4;
/** Milliseconds between two moves of the cars. EMU8086 asks Windows for 50 ms and gets 62.5 ms. */
export const CAR_TICK_MS = 62.5;

/** Size of the picture, in pixels. */
export const CROSSING = { width: 218, height: 194 };
/** Size of a car, in pixels. */
export const CAR = { length: 33, width: 22 };
const STEP = 5;

/** The four roads, named after the side their cars come from; also the order of their lights in port 4. */
export type Road = 'bottom' | 'right' | 'top' | 'left';
export const ROADS: readonly Road[] = ['bottom', 'right', 'top', 'left'];

/** The lights of a road: three bits of port 4. */
export function lights(ports: Ports, road: Road): { red: boolean; yellow: boolean; green: boolean } {
  const bits = ports.read16(TRAFFIC_PORT) >> (ROADS.indexOf(road) * 3);
  return { red: (bits & 1) !== 0, yellow: (bits & 2) !== 0, green: (bits & 4) !== 0 };
}

/**
 * The cars of EMU8086 4.08's Traffic_Lights.exe, one on each road. A car waits before its light unless the green
 * light is on, whatever red and yellow show, and comes back on the same road after it has left the picture.
 */
export class TrafficCars {
  /** Left edge (right, left) or top edge (bottom, top) of each car. Three of them start past their light. */
  readonly at: Record<Road, number> = { bottom: 131, right: 165, top: 14, left: 34 };

  tick(ports: Ports): void {
    const { at } = this;
    const { width, height } = CROSSING;
    const { length } = CAR;
    const go = (road: Road, waitFrom: number, waitTo: number) =>
      lights(ports, road).green || at[road] < waitFrom || at[road] > waitTo;

    if (go('bottom', 134, 140)) {
      at.bottom -= STEP;
      if (at.bottom + length < 0) at.bottom = height + length + 10;
    }
    if (go('right', 159, 165)) {
      at.right -= STEP;
      if (at.right + length < 0) at.right = width + length + 10;
    }
    if (go('top', 4, 10)) {
      at.top += STEP;
      if (at.top + 10 > height) at.top = -length - 10;
    }
    if (go('left', 25, 31)) {
      at.left += STEP;
      if (at.left > width) at.left = -length - 10;
    }
  }
}
