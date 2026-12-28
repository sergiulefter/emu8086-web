/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/** The number at the start of a text, as Visual Basic's Val reads it: spaces do not count, and no number is 0. */
export function val(text: string): number {
  const s = text.replace(/\s/g, '');
  const based = /^&(?:h([\da-f]*)|o([0-7]*))/i.exec(s);
  // only the lowest 16 bits matter, so the start of a very long hexadecimal number can go
  if (based) return based[2] ? parseInt(based[2], 8) : parseInt(based[1]?.slice(-8) || '0', 16);
  const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[ed][+-]?\d+)?/i.exec(s);
  return decimal ? Number(decimal[0].replace(/d/i, 'e')) : 0;
}
