/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';

export const PRINTER_PORT = 130;
/** Lines kept on the paper, so an endless program cannot fill the memory. */
const MAX_LINES = 2000;

/** Characters of the 256 codes: Windows-1252, as in EMU8086 (not the DOS characters), and a box for control codes. */
const CHARACTERS = Array.from(
  new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i)),
  (c) => (c < ' ' || (c >= '\x7f' && c <= '\x9f') ? '\u25af' : c),
);

/**
 * EMU8086 4.08's Printer.exe. The program writes a character to port 130, and the printer sets the port back to 0
 * when it has printed it. The value 0 prints nothing.
 */
export class Printer {
  readonly lines: string[] = [''];
  /** Changes whenever something is printed. */
  version = 0;
  private column = 0;

  /**
   * @param columns characters that fit on a line of the paper now
   * @param bell called for character 7
   */
  constructor(private readonly ports: Ports, private readonly columns: () => number, private readonly bell: () => void) {
    ports.listen(PRINTER_PORT, () => this.take());
    this.take(); // a character written before the printer was opened
  }

  close(): void {
    this.ports.listen(PRINTER_PORT, null);
  }

  newPage(): void {
    this.lines.splice(0, this.lines.length, '');
    this.column = 0;
    this.version++;
  }

  private take(): void {
    const code = this.ports.read8(PRINTER_PORT);
    if (code === 0) return;
    this.print(code);
    this.ports.set(PRINTER_PORT, 0, false);
  }

  private print(code: number): void {
    this.version++;
    switch (code) {
      case 7: this.bell(); break;
      case 9: this.feed(4); break; // EMU8086's horizontal tab is four new lines
      case 10: this.feed(1); break;
      case 12: this.newPage(); break;
      case 13: this.column = 0; break; // the next characters replace those on the line
      default: {
        if (this.column >= this.columns()) this.feed(1);
        const last = this.lines.length - 1;
        const line = this.lines[last];
        this.lines[last] = line.slice(0, this.column) + CHARACTERS[code] + line.slice(this.column + 1);
        this.column++;
      }
    }
  }

  /** Goes to the start of a line further down. */
  private feed(lines: number): void {
    for (let i = 0; i < lines; i++) this.lines.push('');
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
    this.column = 0;
  }
}
