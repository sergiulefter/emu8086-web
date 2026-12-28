/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * The 65536 I/O ports behind IN and OUT.
 *
 * As in EMU8086 4.08, every port is one byte that keeps the last value written to it, by the program or by a
 * virtual device, and a word covers two ports. A port nobody has written reads 0. The values survive a reset
 * and loading another program (EMU8086 keeps them in the file c:\emu8086.io).
 */
import type { PortBus } from '../cpu/cpu';

export const PORT_COUNT = 0x10000;

export class Ports implements PortBus {
  readonly bytes = new Uint8Array(PORT_COUNT);
  /** `port, previous byte` pairs written by the program since this was last set to null; Step Back restores them. */
  journal: number[] | null = null;
  /** Receives a line for each IN and OUT of the program (debug window). */
  log: ((line: string) => void) | null = null;
  /** Number of times the program has used a port of an open virtual device. */
  deviceUses = 0;
  private readonly connected = new Set<number>();
  private readonly listeners = new Map<number, () => void>();

  /** Called when a virtual device is opened or closed. */
  connect(ports: readonly number[], open: boolean): void {
    for (const p of ports) {
      if (open) this.connected.add(p);
      else this.connected.delete(p);
    }
  }

  /** Calls `written` as soon as the program has written to a port; null ends that. */
  listen(port: number, written: (() => void) | null): void {
    if (written) this.listeners.set(port, written);
    else this.listeners.delete(port);
  }

  read8(port: number): number {
    return this.bytes[port & 0xffff];
  }

  read16(port: number): number {
    return this.read8(port) | (this.read8(port + 1) << 8);
  }

  input(port: number, word: boolean): number {
    if (this.connected.has(port)) this.deviceUses++;
    const v = word ? this.read16(port) : this.read8(port);
    this.log?.(`IN ${word ? 'AX' : 'AL'}, port ${portName(port)}: ${v.toString(16).toUpperCase()}h`);
    return v;
  }

  output(port: number, value: number, word: boolean): void {
    if (this.connected.has(port)) this.deviceUses++;
    this.log?.(`OUT port ${portName(port)}, ${value.toString(16).toUpperCase()}h (${word ? 'word' : 'byte'})`);
    this.write(port, value);
    if (word) this.write(port + 1, value >> 8);
    this.listeners.get(port)?.();
    if (word) this.listeners.get((port + 1) & 0xffff)?.();
  }

  /** Writes a value from outside the program (a virtual device); Step Back does not undo it. */
  set(port: number, value: number, word: boolean): void {
    this.bytes[port & 0xffff] = value;
    if (word) this.bytes[(port + 1) & 0xffff] = value >> 8;
  }

  /** Reverts the writes of one instruction. */
  undo(journal: number[]): void {
    for (let i = journal.length - 2; i >= 0; i -= 2) this.bytes[journal[i]] = journal[i + 1];
  }

  private write(port: number, value: number): void {
    const p = port & 0xffff;
    (this.journal ??= []).push(p, this.bytes[p]);
    this.bytes[p] = value;
  }
}

function portName(port: number): string {
  return `${port.toString(16).toUpperCase()}h`;
}
