/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { val } from './basic';

export const SIMPLE_BYTE_PORT = 110;
export const SIMPLE_WORD_PORT = 112;

/** Rounds halves to the even number, as Visual Basic does. */
function round(n: number): number {
  const r = Math.round(n);
  return Math.abs(n % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/**
 * The number typed in a box of EMU8086 4.08's Simple.exe, or null if it does not fit in 32 bits. It is decimal, or
 * hexadecimal with an `h` at the end or `0x` in front. Hexadecimal digits without either end the number.
 */
export function typedNumber(text: string): number | null {
  let s = text;
  if (/h$/i.test(s)) s = `&H${s}`;
  if (/^0x/i.test(s)) s = `&H${s.slice(2)}`;
  const n = val(s);
  if (/^\s*&/.test(s)) return n;
  const whole = round(n);
  return whole > 0x7fffffff || whole < -0x80000000 ? null : whole;
}

/** Whether EMU8086 shows the text in red. It looks only at the decimal digits, so `1FFh` stays black. */
export function looksTooLarge(text: string, max: number): boolean {
  return val(text) > max;
}
