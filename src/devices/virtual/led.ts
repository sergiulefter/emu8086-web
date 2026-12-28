/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';

export const LED_PORT = 199;

/** What the LED display shows: the signed word in port 199 as five digits, after a minus sign or a space. */
export function ledText(ports: Ports): string {
  const word = ports.read16(LED_PORT);
  const value = word > 0x7fff ? word - 0x10000 : word;
  return (value < 0 ? '-' : ' ') + String(Math.abs(value)).padStart(5, '0');
}
