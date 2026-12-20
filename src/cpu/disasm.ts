/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * 8086 disassembler producing EMU8086 4.08 text, as its emulator and debug.exe emulation show it:
 * uppercase mnemonics with its condition-code spellings (JZ, JNE, JNB, JNBE, JPE, JNL, JNLE …),
 * `[BX + SI] + 05h` / `[BP] - 02h` memory operands, word values as `01234h`, byte values and short-jump
 * targets as `0` + digits + `h` (`02h`, `035h`, `0115h`), `b.`/`w.` size prefixes where the operand
 * size is not implied by a register, and prefixes (ES:, CS:, REPE, REPNE, LOCK) as instructions of their own.
 * 60h/61h/68h/6Ah are shown as the 80186 PUSHA/POPA/PUSH imm forms that the
 * emulator executes in EMU8086-compatibility mode (see CPU.allow186).
 */
import { REG16_NAMES, REG8_NAMES, ROM_SEGMENT, SREG_NAMES } from './cpu';

export interface Disassembled {
  /** Number of bytes consumed (1..6 plus prefixes). */
  length: number;
  text: string;
  /** Near/far branch target if statically known. */
  target?: { segment?: number; offset: number };
  /** Memory operand: ModRM addressing (rm, mod, displacement) or a direct offset. */
  mem?: { rm: number; mod: number; disp: number } | { direct: number };
}

export type ByteReader = (offset: number) => number;

const ALU = ['ADD', 'OR', 'ADC', 'SBB', 'AND', 'SUB', 'XOR', 'CMP'];
const SHIFTS = ['ROL', 'ROR', 'RCL', 'RCR', 'SHL', 'SHR', 'SETMO', 'SAR'];
// EMU8086 4.08's spellings (its debug.exe emulation, opcodes 70h-7Fh)
const JCC = ['JO', 'JNO', 'JB', 'JNB', 'JZ', 'JNE', 'JBE', 'JNBE', 'JS', 'JNS', 'JPE', 'JPO', 'JL', 'JNL', 'JLE', 'JNLE'];
const PREFIXES: Record<number, string> = { 0x26: 'ES:', 0x2e: 'CS:', 0x36: 'SS:', 0x3e: 'DS:', 0xf2: 'REPNE', 0xf3: 'REPE', 0xf0: 'LOCK', 0xf1: 'LOCK' };
const EA = ['BX + SI', 'BX + DI', 'BP + SI', 'BP + DI', 'SI', 'DI', 'BP', 'BX'];

export function hex(v: number, digits: number): string {
  return v.toString(16).toUpperCase().padStart(digits, '0');
}

/** EMU8086 disassembly literal: always a leading 0, padded digits, `h` suffix (`INT 010h`, `MOV AX, 0B800h`). */
export function hexLiteral(v: number, digits: number): string {
  return '0' + hex(v, digits) + 'h';
}

/** EMU8086 byte value or short-jump target: a leading 0 and only the needed digits (`02h`, `035h`, `0115h`). */
export function byteLiteral(v: number): string {
  return '0' + v.toString(16).toUpperCase() + 'h';
}

export function disassemble(read: ByteReader, offset: number, segment = 0): Disassembled {
  let pos = offset;
  const next = () => read(pos++ & 0xffff) & 0xff;
  const next16 = () => {
    const lo = next();
    return lo | (next() << 8);
  };
  const op = next();
  // EMU8086 lists (and steps) each prefix as an instruction of its own
  if (PREFIXES[op]) return { length: 1, text: PREFIXES[op] };

  let memRef: Disassembled['mem'];
  interface M { mod: number; reg: number; rm: number; mem: string }
  const modrm = (): M => {
    const b = next();
    const mod = b >> 6;
    const reg = (b >> 3) & 7;
    const rm = b & 7;
    if (mod === 3) return { mod, reg, rm, mem: '' };
    // EMU8086 writes the displacement after the brackets: [BX] + 05h, [BP] - 02h, [BX + DI] + 01234h
    let mem: string;
    if (mod === 0 && rm === 6) {
      const direct = next16();
      memRef = { direct };
      mem = `[${hexLiteral(direct, 4)}]`;
    } else {
      mem = `[${EA[rm]}]`;
      let disp = 0;
      if (mod === 1) {
        const d = next();
        disp = d & 0x80 ? d - 0x100 : d;
        mem += disp < 0 ? ` - ${byteLiteral(-disp)}` : ` + ${byteLiteral(disp)}`;
      } else if (mod === 2) {
        disp = next16();
        mem += ` + ${hexLiteral(disp, 4)}`;
      }
      memRef = { rm, mod, disp };
    }
    return { mod, reg, rm, mem };
  };
  const rm8 = (m: M, sized = false) => (m.mod === 3 ? REG8_NAMES[m.rm] : (sized ? 'b.' : '') + m.mem);
  const rm16 = (m: M, sized = false) => (m.mod === 3 ? REG16_NAMES[m.rm] : (sized ? 'w.' : '') + m.mem);
  const imm8 = () => byteLiteral(next());
  const imm16 = () => hexLiteral(next16(), 4);
  const rel8 = () => {
    const d = next();
    return (pos + (d & 0x80 ? d - 0x100 : d)) & 0xffff;
  };
  const rel16 = () => {
    const d = next16();
    return (pos + d) & 0xffff;
  };
  const moffs = () => {
    const direct = next16();
    memRef = { direct };
    return `[${hexLiteral(direct, 4)}]`;
  };

  let text = '';
  let target: Disassembled['target'];

  if (op < 0x40 && (op & 7) < 6) {
    const name = ALU[op >> 3];
    switch (op & 7) {
      case 0: { const m = modrm(); text = `${name} ${rm8(m)}, ${REG8_NAMES[m.reg]}`; break; }
      case 1: { const m = modrm(); text = `${name} ${rm16(m)}, ${REG16_NAMES[m.reg]}`; break; }
      case 2: { const m = modrm(); text = `${name} ${REG8_NAMES[m.reg]}, ${rm8(m)}`; break; }
      case 3: { const m = modrm(); text = `${name} ${REG16_NAMES[m.reg]}, ${rm16(m)}`; break; }
      case 4: text = `${name} AL, ${imm8()}`; break;
      case 5: text = `${name} AX, ${imm16()}`; break;
    }
  } else if (op >= 0x40 && op <= 0x5f) {
    text = `${['INC', 'DEC', 'PUSH', 'POP'][(op - 0x40) >> 3]} ${REG16_NAMES[op & 7]}`;
  } else if (op === 0x60 || op === 0x61) {
    text = op === 0x60 ? 'PUSHA' : 'POPA';
  } else if (op === 0x68) {
    text = `PUSH ${imm16()}`;
  } else if (op === 0x6a) {
    text = `PUSH ${imm8()}`; // EMU8086 shows the byte as written: PUSH 03h
  } else if (op >= 0x60 && op <= 0x7f) {
    const t = rel8();
    target = { offset: t };
    text = `${JCC[op & 0x0f]} ${byteLiteral(t)}`;
  } else if (op >= 0x91 && op <= 0x97) {
    text = `XCHG AX, ${REG16_NAMES[op & 7]}`;
  } else if (op >= 0xb0 && op <= 0xb7) {
    text = `MOV ${REG8_NAMES[op & 7]}, ${imm8()}`;
  } else if (op >= 0xb8 && op <= 0xbf) {
    text = `MOV ${REG16_NAMES[op & 7]}, ${imm16()}`;
  } else if (op >= 0xd8 && op <= 0xdf) {
    const m = modrm();
    text = `ESC ${((op & 7) << 3) | m.reg}, ${rm16(m)}`;
  } else {
    switch (op) {
      case 0x06: case 0x0e: case 0x16: case 0x1e: text = `PUSH ${SREG_NAMES[(op >> 3) & 3]}`; break;
      case 0x07: case 0x0f: case 0x17: case 0x1f: text = `POP ${SREG_NAMES[(op >> 3) & 3]}`; break;
      case 0x27: text = 'DAA'; break;
      case 0x2f: text = 'DAS'; break;
      case 0x37: text = 'AAA'; break;
      case 0x3f: text = 'AAS'; break;
      case 0x80: case 0x81: case 0x82: case 0x83: {
        const m = modrm();
        const word = op & 1;
        let imm: string;
        // EMU8086 shows the raw byte of a sign-extended immediate (ADD BX, -1 is "ADD BX, 0FFh")
        if (op === 0x83) imm = imm8();
        else imm = word ? imm16() : imm8();
        text = `${ALU[m.reg]} ${word ? rm16(m, true) : rm8(m, true)}, ${imm}`;
        break;
      }
      case 0x84: { const m = modrm(); text = `TEST ${rm8(m)}, ${REG8_NAMES[m.reg]}`; break; }
      case 0x85: { const m = modrm(); text = `TEST ${rm16(m)}, ${REG16_NAMES[m.reg]}`; break; }
      case 0x86: { const m = modrm(); text = `XCHG ${rm8(m)}, ${REG8_NAMES[m.reg]}`; break; }
      case 0x87: { const m = modrm(); text = `XCHG ${rm16(m)}, ${REG16_NAMES[m.reg]}`; break; }
      case 0x88: { const m = modrm(); text = `MOV ${rm8(m)}, ${REG8_NAMES[m.reg]}`; break; }
      case 0x89: { const m = modrm(); text = `MOV ${rm16(m)}, ${REG16_NAMES[m.reg]}`; break; }
      case 0x8a: { const m = modrm(); text = `MOV ${REG8_NAMES[m.reg]}, ${rm8(m)}`; break; }
      case 0x8b: { const m = modrm(); text = `MOV ${REG16_NAMES[m.reg]}, ${rm16(m)}`; break; }
      case 0x8c: { const m = modrm(); text = `MOV ${rm16(m)}, ${SREG_NAMES[m.reg & 3]}`; break; }
      case 0x8d: { const m = modrm(); text = `LEA ${REG16_NAMES[m.reg]}, ${rm16(m)}`; break; }
      case 0x8e: { const m = modrm(); text = `MOV ${SREG_NAMES[m.reg & 3]}, ${rm16(m)}`; break; }
      case 0x8f: { const m = modrm(); text = `POP ${rm16(m, true)}`; break; }
      case 0x90: text = 'NOP'; break;
      case 0x98: text = 'CBW'; break;
      case 0x99: text = 'CWD'; break;
      case 0x9a: {
        const off = next16();
        const seg = next16();
        target = { segment: seg, offset: off };
        text = `CALL ${hex(seg, 4)}:${hex(off, 4)}`;
        break;
      }
      case 0x9b: text = 'WAIT'; break;
      case 0x9c: text = 'PUSHF'; break;
      case 0x9d: text = 'POPF'; break;
      case 0x9e: text = 'SAHF'; break;
      case 0x9f: text = 'LAHF'; break;
      case 0xa0: text = `MOV AL, ${moffs()}`; break;
      case 0xa1: text = `MOV AX, ${moffs()}`; break;
      case 0xa2: text = `MOV ${moffs()}, AL`; break;
      case 0xa3: text = `MOV ${moffs()}, AX`; break;
      case 0xa4: text = 'MOVSB'; break;
      case 0xa5: text = 'MOVSW'; break;
      case 0xa6: text = 'CMPSB'; break;
      case 0xa7: text = 'CMPSW'; break;
      case 0xa8: text = `TEST AL, ${imm8()}`; break;
      case 0xa9: text = `TEST AX, ${imm16()}`; break;
      case 0xaa: text = 'STOSB'; break;
      case 0xab: text = 'STOSW'; break;
      case 0xac: text = 'LODSB'; break;
      case 0xad: text = 'LODSW'; break;
      case 0xae: text = 'SCASB'; break;
      case 0xaf: text = 'SCASW'; break;
      case 0xc0: case 0xc2: text = `RET ${imm16()}`; break;
      case 0xc1: case 0xc3: text = 'RET'; break;
      case 0xc4: { const m = modrm(); text = `LES ${REG16_NAMES[m.reg]}, ${rm16(m)}`; break; }
      case 0xc5: { const m = modrm(); text = `LDS ${REG16_NAMES[m.reg]}, ${rm16(m)}`; break; }
      case 0xc6: { const m = modrm(); text = `MOV ${rm8(m, true)}, ${imm8()}`; break; }
      case 0xc7: { const m = modrm(); text = `MOV ${rm16(m, true)}, ${imm16()}`; break; }
      case 0xc8: case 0xca: text = `RETF ${imm16()}`; break;
      case 0xc9: case 0xcb: text = 'RETF'; break;
      case 0xcc: text = 'INT 3'; break;
      case 0xcd: text = `INT ${imm8()}`; break;
      case 0xce: text = 'INTO'; break;
      case 0xcf: text = 'IRET'; break;
      case 0xd0: case 0xd1: case 0xd2: case 0xd3: {
        const m = modrm();
        const dst = op & 1 ? rm16(m, true) : rm8(m, true);
        text = `${SHIFTS[m.reg]} ${dst}, ${op & 2 ? 'CL' : '1'}`;
        break;
      }
      case 0xd4: { const b = next(); text = b === 10 ? 'AAM' : `AAM ${byteLiteral(b)}`; break; }
      case 0xd5: { const b = next(); text = b === 10 ? 'AAD' : `AAD ${byteLiteral(b)}`; break; }
      case 0xd6: text = 'SALC'; break;
      case 0xd7: text = 'XLATB'; break;
      case 0xe0: case 0xe1: case 0xe2: case 0xe3: {
        const t = rel8();
        target = { offset: t };
        text = `${['LOOPNE', 'LOOPE', 'LOOP', 'JCXZ'][op - 0xe0]} ${byteLiteral(t)}`;
        break;
      }
      case 0xe4: text = `IN AL, ${imm8()}`; break;
      case 0xe5: text = `IN AX, ${imm8()}`; break;
      case 0xe6: text = `OUT ${imm8()}, AL`; break;
      case 0xe7: text = `OUT ${imm8()}, AX`; break;
      case 0xe8: { const t = rel16(); target = { offset: t }; text = `CALL ${hexLiteral(t, 4)}`; break; }
      case 0xe9: { const t = rel16(); target = { offset: t }; text = `JMP ${hexLiteral(t, 4)}`; break; }
      case 0xea: {
        const off = next16();
        const seg = next16();
        target = { segment: seg, offset: off };
        text = `JMP ${hex(seg, 4)}:${hex(off, 4)}`;
        break;
      }
      case 0xeb: { const t = rel8(); target = { offset: t }; text = `JMP ${byteLiteral(t)}`; break; }
      case 0xec: text = 'IN AL, DX'; break;
      case 0xed: text = 'IN AX, DX'; break;
      case 0xee: text = 'OUT DX, AL'; break;
      case 0xef: text = 'OUT DX, AX'; break;
      case 0xf4: text = 'HLT'; break;
      case 0xf5: text = 'CMC'; break;
      case 0xf6: case 0xf7: {
        const m = modrm();
        const word = op & 1;
        const dst = word ? rm16(m, true) : rm8(m, true);
        const names = ['TEST', 'TEST', 'NOT', 'NEG', 'MUL', 'IMUL', 'DIV', 'IDIV'];
        text = m.reg < 2 ? `TEST ${dst}, ${word ? imm16() : imm8()}` : `${names[m.reg]} ${dst}`;
        break;
      }
      case 0xf8: text = 'CLC'; break;
      case 0xf9: text = 'STC'; break;
      case 0xfa: text = 'CLI'; break;
      case 0xfb: text = 'STI'; break;
      case 0xfc: text = 'CLD'; break;
      case 0xfd: text = 'STD'; break;
      case 0xfe: {
        const m = modrm();
        text = m.reg < 2 ? `${m.reg ? 'DEC' : 'INC'} ${rm8(m, true)}` : `DB 0FEh ; undefined /${m.reg}`;
        break;
      }
      case 0xff: {
        // Emulator service trap inside the BIOS ROM segment: FF FF CD nn. EMU8086 4.08 lists the two FF
        // bytes as "BIOS DI" and the CD nn that follows as its own INT line, although the CPU executes all
        // four bytes in one step (F400:0150 -> F400:0154 for INT 20h).
        if (segment === ROM_SEGMENT && read(pos & 0xffff) === 0xff && read((pos + 1) & 0xffff) === 0xcd) {
          pos += 1;
          text = 'BIOS DI';
          break;
        }
        const m = modrm();
        switch (m.reg) {
          case 0: text = `INC ${rm16(m, true)}`; break;
          case 1: text = `DEC ${rm16(m, true)}`; break;
          case 2: text = `CALL ${rm16(m, true)}`; break; // EMU8086: JMP w.[SI] + 0013Bh
          case 3: text = `CALL FAR ${rm16(m)}`; break;
          case 4: text = `JMP ${rm16(m, true)}`; break;
          case 5: text = `JMP FAR ${rm16(m)}`; break;
          default: text = `PUSH ${rm16(m, true)}`; break;
        }
        break;
      }
      default:
        text = `DB ${hexLiteral(op, 2)}`;
    }
  }
  return { length: pos - offset, text, target, ...(memRef ? { mem: memRef } : {}) };
}
