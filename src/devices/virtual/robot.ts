/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';

export const COMMAND_PORT = 9;
export const DATA_PORT = 10;
export const STATUS_PORT = 11;

/** Bits of the status port. The data bit stays on after the first look. */
export const HAS_DATA = 1;
export const IS_BUSY = 2;
export const FAILED = 4;

export const COLUMNS = 9;
export const ROWS = 6;
/** Times measured in EMU8086 4.08; the other commands take no time. */
export const MOVE_MS = 515;
export const TURN_MS = 250;

/** Nothing, a wall, a lamp that is off, a lamp that is on. */
export type Cell = '.' | '#' | 'o' | '*';
/** What a click puts on the map; null until a tool has been chosen. */
export type Tool = 'robot' | 'wall' | 'lamp' | 'eraser' | null;

export interface RobotMap {
  /** The cells row by row, one character each. */
  cells: string;
  x: number;
  y: number;
  /** Degrees to the left of facing right: 0, 90 (up), 180 or 270. */
  facing: number;
}

/** The map that comes with EMU8086 4.08. */
export const DEFAULT_MAP: RobotMap = {
  cells: [
    '.......o.',
    '.*..#...#',
    'o........',
    '.........',
    '..#....o.',
    '.........',
  ].join(''),
  x: 0,
  y: 1,
  facing: 270,
};

/** What the robot reports in the data port about the cell in front of it. */
const SEEN: Record<Cell, number> = { '.': 0, '#': 255, '*': 7, o: 8 };

const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < COLUMNS && y < ROWS;

/** The map saved in the browser, or the default one when it is missing or damaged. */
export function savedMap(saved: Partial<RobotMap> | null): RobotMap {
  const { cells, x, y, facing } = saved ?? {};
  const ok = typeof cells === 'string' && cells.length === COLUMNS * ROWS && /^[.#o*]+$/.test(cells)
    && Number.isInteger(x) && Number.isInteger(y) && inMap(x!, y!) && [0, 90, 180, 270].includes(facing!);
  return ok ? { cells, x: x!, y: y!, facing: facing! } : DEFAULT_MAP;
}

/**
 * EMU8086 4.08's Robot.exe. The program writes a command to port 9 and reads the result from ports 10 and 11. A
 * command that comes while the robot is busy sets the error bit and is carried out afterwards.
 */
export class Robot {
  x: number;
  y: number;
  facing: number;
  /** False after something else was put in the robot's place. It still obeys, and shows up when it moves. */
  visible = true;
  moving = false;
  /** 1 or -1 while the robot is halfway through a turn to the left or to the right. */
  turning = 0;
  tool: Tool = null;
  message = '';
  /** The last command, result and status, as shown in the window. */
  command = 0;
  data = 0;
  status = 0;
  private readonly cells: Cell[];
  private waiting = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** @param changed called after the map has changed or the robot has finished */
  constructor(private readonly ports: Ports, map: RobotMap, private readonly changed: () => void) {
    this.cells = [...map.cells] as Cell[];
    this.x = map.x;
    this.y = map.y;
    this.facing = map.facing;
    this.setStatus(0);
    ports.listen(COMMAND_PORT, () => this.receive());
  }

  close(): void {
    clearTimeout(this.timer);
    this.ports.listen(COMMAND_PORT, null);
  }

  /** The map to save. */
  get map(): RobotMap {
    return { cells: this.cells.join(''), x: this.x, y: this.y, facing: this.facing };
  }

  get busy(): boolean {
    return (this.status & IS_BUSY) !== 0;
  }

  cell(x: number, y: number): Cell {
    return inMap(x, y) ? this.cells[y * COLUMNS + x] : '#';
  }

  /** Choosing the same tool again gives the eraser. */
  choose(tool: Tool): void {
    this.tool = this.tool === tool ? 'eraser' : tool;
    this.changed();
  }

  /** A click on the map with the chosen tool. */
  edit(x: number, y: number): void {
    if (!this.tool) return;
    this.message = this.busy ? 'MOVING!' : '';
    if (!this.busy) this.place(x, y);
    this.changed();
  }

  switchAllLamps(on: boolean): void {
    this.cells.forEach((c, i) => {
      if (c === 'o' || c === '*') this.cells[i] = on ? '*' : 'o';
    });
    this.changed();
  }

  private place(x: number, y: number): void {
    const here = this.visible && this.x === x && this.y === y;
    const old = this.cell(x, y);
    if (this.tool === 'robot') {
      this.facing = here ? (this.facing + 90) % 360 : 0;
      this.show(x, y);
      return;
    }
    if (here) this.visible = false;
    let cell: Cell = '.';
    if (this.tool === 'wall' && old !== '#') cell = '#';
    if (this.tool === 'lamp' && old !== 'o') cell = old === '*' ? 'o' : '*';
    this.setCell(x, y, cell);
  }

  private setCell(x: number, y: number, cell: Cell): void {
    this.cells[y * COLUMNS + x] = cell;
  }

  private show(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.visible = true;
    this.setCell(x, y, '.');
  }

  private setStatus(status: number): void {
    this.status = status;
    this.ports.set(STATUS_PORT, status, false);
  }

  private receive(): void {
    if (this.busy) {
      this.waiting = true;
      this.message = 'BUSY!';
      this.setStatus(this.status | FAILED);
    } else {
      this.obey();
    }
  }

  private obey(): void {
    this.message = '';
    this.command = this.ports.read8(COMMAND_PORT);
    const [x, y] = this.front();
    const cell = this.cell(x, y);
    let failed = false;
    switch (this.command) {
      case 0:
        break;
      case 1:
        if (cell === '.') {
          this.show(x, y);
          this.moving = true;
          this.start(MOVE_MS);
          return;
        }
        failed = true;
        break;
      case 2:
      case 3:
        this.turning = this.command === 2 ? 1 : -1;
        this.facing = (this.facing + this.turning * 90 + 360) % 360;
        this.show(this.x, this.y);
        this.start(TURN_MS);
        return;
      case 4:
        this.data = SEEN[cell];
        this.ports.set(DATA_PORT, this.data, false);
        this.status |= HAS_DATA;
        break;
      case 5:
      case 6: {
        const on = this.command === 5;
        failed = cell !== (on ? 'o' : '*');
        if (!failed) {
          this.setCell(x, y, on ? '*' : 'o');
          this.changed();
        }
        break;
      }
      default:
        failed = true;
    }
    this.setStatus((this.status & HAS_DATA) | (failed ? FAILED : 0));
  }

  private front(): [number, number] {
    switch (this.facing) {
      case 0: return [this.x + 1, this.y];
      case 90: return [this.x, this.y - 1];
      case 180: return [this.x - 1, this.y];
      default: return [this.x, this.y + 1];
    }
  }

  private start(ms: number): void {
    this.setStatus((this.status & HAS_DATA) | IS_BUSY);
    this.timer = setTimeout(() => {
      this.moving = false;
      this.turning = 0;
      this.setStatus(this.status & ~IS_BUSY);
      if (this.waiting) {
        this.waiting = false;
        this.obey();
      }
      this.changed();
    }, ms);
  }
}
