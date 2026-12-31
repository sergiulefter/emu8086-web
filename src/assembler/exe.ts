/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/** The MZ (.EXE) file as EMU8086 4.08 writes it: a 512-byte header with the relocation table at 1Eh, then the image. */

export interface Relocation {
  /** Paragraph of the segment holding the word, relative to the start of the image. */
  segment: number;
  offset: number;
}

/** What the header says; paragraphs are relative to the start of the image. */
export interface ExeInfo {
  cs: number;
  ip: number;
  ss: number;
  sp: number;
  /** Words that hold a segment address: the loader adds the segment the image is loaded at. */
  relocations: Relocation[];
}

const RELOCATION_TABLE = 0x1e;

/** Size of the header: one 512-byte page, more only for a relocation table that does not fit. */
export function exeHeaderSize(exe: ExeInfo): number {
  return Math.ceil((RELOCATION_TABLE + exe.relocations.length * 4) / 512) * 512;
}

export function buildExe(image: Uint8Array, exe: ExeInfo): Uint8Array {
  const headerSize = exeHeaderSize(exe);
  const file = new Uint8Array(headerSize + image.length);
  file.set(image, headerSize);
  const w = (at: number, v: number) => {
    file[at] = v & 0xff;
    file[at + 1] = (v >> 8) & 0xff;
  };
  w(0x00, 0x5a4d); // "MZ"
  w(0x02, file.length % 512);
  w(0x04, Math.ceil(file.length / 512));
  w(0x06, exe.relocations.length);
  w(0x08, headerSize / 16);
  w(0x0a, 0); // minimum extra memory
  w(0x0c, 0xffff); // maximum extra memory
  w(0x0e, exe.ss);
  w(0x10, exe.sp);
  w(0x14, exe.ip);
  w(0x16, exe.cs);
  w(0x18, RELOCATION_TABLE);
  w(0x1c, 1);
  exe.relocations.forEach((r, i) => {
    w(RELOCATION_TABLE + i * 4, r.offset);
    w(RELOCATION_TABLE + i * 4 + 2, r.segment);
  });
  // the checksum makes the sum of all words FFFFh
  let sum = 0;
  for (let i = 0; i < file.length; i++) sum += file[i] << (8 * (i & 1));
  w(0x12, ~sum & 0xffff);
  return file;
}

/** Largest image that fits between 0710:0000 and the video memory at A000:0000. */
export const MAX_EXE_IMAGE = 0xa0000 - 0x7100;

/** Reads an .EXE file; throws with a message for the user when it is not one that can be loaded. */
export function parseExe(file: Uint8Array): { image: Uint8Array; exe: ExeInfo } {
  const r = (at: number) => (file[at] ?? 0) | ((file[at + 1] ?? 0) << 8);
  if (file.length < 0x1c || (r(0) !== 0x5a4d && r(0) !== 0x4d5a)) throw new Error('this is not an EXE program.');
  const next = r(0x3c) | (r(0x3e) << 16);
  if (r(0x18) >= 0x40 && next > 0x40 && next + 1 < file.length
    && ['PE', 'NE', 'LE', 'LX'].includes(String.fromCharCode(file[next], file[next + 1]))) {
    throw new Error('this is a Windows program; only DOS programs can be loaded.');
  }
  const start = r(8) * 16;
  const last = r(2);
  const size = r(4) * 512 - (last ? 512 - last : 0);
  const image = file.slice(start, Math.min(file.length, size));
  if (start < 0x1c || !image.length) throw new Error('the header of this EXE program is damaged.');
  if (image.length > MAX_EXE_IMAGE) throw new Error('the program is too large.');
  const relocations: Relocation[] = [];
  for (let i = 0; i < r(6); i++) {
    const at = r(0x18) + i * 4;
    const reloc = { offset: r(at), segment: r(at + 2) };
    if (at + 4 > file.length || reloc.segment * 16 + reloc.offset + 2 > image.length) {
      throw new Error('the relocation table of this EXE program is damaged.');
    }
    relocations.push(reloc);
  }
  return { image, exe: { cs: r(0x16), ip: r(0x14), ss: r(0x0e), sp: r(0x10), relocations } };
}
