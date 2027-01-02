# Support matrix

## Instructions (CPU and assembler)

The CPU executes every 8086/8088 opcode, including the undocumented aliases (60h–6Fh Jcc aliases, C0h/C1h/C8h/C9h,
D6h SALC, `POP CS`, shift group /6 SETMO). It is verified against all 323 opcode files of the SingleStepTests/8088
hardware suite. In the application, 60h/61h/68h/6Ah run as the 80186 PUSHA/POPA/PUSH-immediate forms, for
EMU8086 compatibility (ADR-001).

| Group | Mnemonics (assembler) | Notes |
|---|---|---|
| Data transfer | MOV, PUSH, POP, XCHG, XLAT/XLATB, IN, OUT, LEA, LDS, LES, LAHF, SAHF, PUSHF, POPF | `MOV sreg, imm` → error (EMU8086 message); `MOV CS, …` and `POP CS` → error |
| Arithmetic | ADD, ADC, SUB, SBB, CMP, INC, DEC, NEG, MUL, IMUL, DIV, IDIV, CBW, CWD, AAA, AAS, AAM, AAD, DAA, DAS | divide error → INT 0 → explicit stop message |
| Logic / shifts | AND, OR, XOR, NOT, TEST, SHL/SAL, SHR, SAR, ROL, ROR, RCL, RCR | count 1, CL, or an immediate up to 31 (expanded to repeated single shifts) |
| Strings | MOVSB/W, CMPSB/W, SCASB/W, LODSB/W, STOSB/W, MOVS/CMPS/SCAS/LODS/STOS with operands; REP/REPE/REPZ/REPNE/REPNZ | segment override on the source operand |
| Control | JMP (short/near/far, register, memory), CALL (near/far/register/memory), RET/RETN/RETF [n], Jcc (all 30 aliases), LOOP/LOOPE/LOOPZ/LOOPNE/LOOPNZ, JCXZ, INT, INT 3, INTO, IRET | out-of-range Jcc → opposite Jcc + JMP; out-of-range JCXZ → `OR CX, CX` + JNZ + JMP and out-of-range LOOP → `DEC CX` + JCXZ + JMP, which change the flags, as in EMU8086; out-of-range LOOPE/LOOPNE → error (the code EMU8086 generates does not stop when CX reaches 0); a colon after the target (`jne done:`) is accepted |
| Processor control | CLC, STC, CMC, CLD, STD, CLI, STI, HLT, NOP, WAIT/FWAIT, LOCK | ESC (FPU) → error |
| 80186 (EMU8086 accepts) | PUSH imm, PUSHA, POPA | assembled with a warning |

## Addressing modes
`[BX]`, `[BP]`, `[SI]`, `[DI]`, `[BX+SI]`, `[BX+DI]`, `[BP+SI]`, `[BP+DI]`, each with an optional 8- or 16-bit
displacement; direct `[1234h]`; variables (`var`, `var[BX]`, `[var+2]`, `var+2[SI]`); segment overrides
(`ES:[DI]`, `[ES:DI]`, `CS:var`). `BP`-based addresses default to SS. Size comes from the register,
`BYTE/WORD/DWORD PTR`, `b.`/`w.`, or the variable type (a `DD` variable used with a 16-bit register is a word access,
as in EMU8086's double_word example). `MOV` between AL/AX and a direct address follows EMU8086: a variable declared in
another size turns off the short form (with `w1 DW 1`, `MOV AL, BYTE PTR w1` is `8A 06 …`, not `A0 …`); otherwise the
short form is used and a written size is ignored, even a wrong one (with `b1 DB 1`, `MOV w. b1, AL` is `A2 …`). An operand that starts with `(` is a memory reference, as in
EMU8086 (`MOV AX, (2+3)*4` reads the word at offset 20). Without any of these, the size follows EMU8086 4.08: a byte
when the immediate fits in -128..255 or there is no immediate (`MOV [BX], 5`, `INC [BX]`), a word otherwise
(`MOV [BX], 300`).

## Directives and syntax
| Item | Status |
|---|---|
| `ORG`, `DB`, `DW`, `DD`, `n DUP(…)`, `?`, strings `'…'` / `"…"` (a doubled quote stays two quote characters, as in EMU8086) | supported. As in EMU8086 4.08, DUP does not nest: an inner `n DUP(…)` stores just `n` (`2 DUP(1, 2 DUP(7))` is `01 02 01 02`) |
| Instruction names as labels (`wait:`, `loop:`) | supported, as in EMU8086; `wait` can also name a variable, constant or procedure |
| a comma at the end of a `DB` or `DW` list | ignored, as in EMU8086; an error after `DD`, where EMU8086 stores an extra zero |
| `name: DB …` | a label, not a variable, as in EMU8086 (`mov dx, msg` loads the offset of msg) |
| `name MACRO p1, p2 … ENDM` (or `name ENDM`), `LOCAL` | supported as in EMU8086 4.08: defined before use; arguments split by commas or blanks, quotes keep a string whole; textual, case-insensitive substitution (not in the instruction name or inside quotes); missing arguments are empty, extra ones ignored; `LOCAL x` becomes `X_LOC<n>TMP`; errors point at the call line |
| `INCLUDE 'emu8086.inc'` (quoted or bare name) | supported: EMU8086 4.08's emu8086.inc is bundled unchanged (PRINT, PRINTN, PUTC, GOTOXY, CURSOROFF, CURSORON and the DEFINE_… procedures). Other file names are reported as not found. |
| `name LABEL type` | supported: a plain label, the type is ignored, as in EMU8086. `MOV name, x` writes to memory there, also for `name:` labels |
| `DQ`, `DT` | an extra with a warning (EMU8086 4.08 rejects them): 8 and 10 bytes, integers only; a decimal number after `DT` is packed BCD |
| `EQU` (numeric, text, strings; an EQU of a variable acts as that variable), `=` (redefinable) | supported |
| `name PROC [NEAR\|FAR]` / `name ENDP` (names must match; RET in a FAR PROC → RETF; `CALL far_proc` → `PUSH CS` + `CALL`, or a far call when it is in another segment), `END [label]` (also the BIN entry point) | supported |
| `NAME`, `TITLE`, `PAGE`, `ASSUME`, `.8086`, `.186`, `SUBTTL` | accepted and ignored |
| `COMMENT <delim> … <delim>` | supported |
| `OFFSET` (also `OFFSET var[2]`), `SHORT`, `NEAR PTR`, `FAR PTR`, `$` (`$3` means `$+3`, as in EMU8086's tutorial) | supported |
| `SEG name`, names of segments | in EXE programs a number that the loader adjusts, usable where an immediate word is. In COM programs `SEG` is only the source of `MOV` to a 16-bit register or memory, assembled as `MOV …, CS` like EMU8086 (they have one segment). An undefined name is an error; EMU8086 stores 0 |
| operators `+ - * / %`, `<< >>`, `& ^ \|`, parentheses | supported, with C precedence as in EMU8086 (`1 + 2 << 3` is 24). Division or `%` by zero is an error; EMU8086 gives 0 |
| `HIGH`, `LOW`, `LENGTH`, `SIZE`, `TYPE`, `MOD`, `SHL`, `SHR`, `AND`, `OR`, `XOR`, `NOT` as expression operators | "wrong parameters", as in EMU8086 4.08, which does not have them. These words are free for your own names (EMU8086's examples use `size = ($ - x1) / 2`). |
| numbers: `162`, `162d`, `0B800h`, `0x1F`, `0000_1111b`, `17o`, `17q`, `'A'`, `'AB'` | supported (`q` is an extra) |
| `.RADIX base` | supported: numeric base 2–16, decimal selectors; explicit suffixes and `0x` override the default |
| `#make_com#`, `#make_bin#`, `#make_boot#`, `#LOAD_SEGMENT=…#`, `#LOAD_OFFSET=…#`, `#CS=…#` … `#SP=…#`, `#AX=…#`, `#AL=…#` … | supported |
| `#MEM=address,bytes-address,bytes#` | supported for BIN/boot: physical or segment:offset addresses, hexadecimal byte strings; reapplied on reset/reload |
| `name SEGMENT [attributes]` / `[name] ENDS` | supported: with `END label` they make an EXE program (512-byte header, relocations), without it a BIN program, as in EMU8086. Attributes and `ASSUME` are accepted and change nothing, except `STACK`: that segment, or one named `stack`, gives SS:SP. A segment cannot be opened twice |
| `.MODEL`, `.STACK [size]`, `.DATA`, `.CODE`, `@data`, `@code`, `.STARTUP`, `.EXIT` | supported: an EXE program, or a COM program with `.MODEL TINY` or `ORG 100h` (`.DATA` is then a jump to `.CODE`, as in EMU8086). `@code` is an extra |
| `#make_exe#` | supported: an EXE program also without segments |
| `.DATA?`, `.CONST`, `.FARDATA`, `GROUP`, `EXTRN/PUBLIC` | explicit "not supported" diagnostic |
| `#start=program.exe#` | opens a virtual device when the program is loaded, see "Virtual devices" below. As in EMU8086 the case does not matter, `.exe` is required, several lines open several devices, an unknown name shows "cannot start this device", and a line without the closing `#` is ignored |
| `#fasm#`, `#masm#` | warning, ignored |

`.RADIX` starts at decimal for each assembly and affects subsequent unsuffixed literals, including data,
expressions and addresses. Base selectors themselves use decimal unless explicitly suffixed. EMU8086's
[release notes](https://raw.githubusercontent.com/surendrajat/emu8086/master/version.txt) document bases
2/8/10/16 and suffix priority: under base 16, `123D` is decimal 123 and `101B` is binary 5;
`8F0B` and `0ABCD` are errors, while `8F0Bh`, `0ABCDh` and `0ABCE` are valid.
Intermediate bases are accepted using MASM's [2–16 range](https://learn.microsoft.com/en-us/cpp/assembler/masm/dot-radix).
Only a single numeric base selector is implemented; expressions or symbol names as selectors are rejected.
These behaviors are checked against documentation and regression tests, not against a running EMU8086 binary.

`#MEM` follows the [compiler documentation](https://surendrajat.github.io/emu8086/documentation/compiler.html):
addresses and byte strings are hexadecimal independently of `.RADIX`, each byte has two digits, spaces
inside byte strings are ignored, and `-` separates entries. For example, `#MEM=0100:0200,3412#` initializes
the word at `0100:0200` to `1234h`. These presets are loader metadata, not bytes appended to the executable.
They replace the default BIN stack/HLT presets. COM use produces an explicit diagnostic.

Implementation policies where the documentation is silent: entries (including repeated `#MEM` lines)
are applied in source order after loading the executable, so later writes win. Segment and offset must
fit in 16 bits; physical addresses must be within `0`–`FFFFF`. Logical addresses and byte streams wrap
on the existing 20-bit memory bus; byte streams advance through physical memory, not within a segment.
One byte string is limited to 1 MiB. These policies are tested but have not been compared with EMU8086.
Raw `.bin` files do not carry presets; importing/exporting external `.binf` sidecars is not implemented.

## Interrupt services
| Vector | Functions | Notes |
|---|---|---|
| INT 21h | 00h, 01h, 02h, 05h, 06h, 07h, 08h, 09h, 0Ah, 0Bh, 0Ch, 25h, 2Ah, 2Ch, 35h, 4Ch | 09h fails after 2000 bytes without `$`; 05h prints on the virtual printer; 0Ah supports backspace; 4Ch reports the exit code |
| INT 20h | terminate | |
| INT 10h | 00h (text modes 0–3, 7; graphics mode 13h), 01h, 02h, 03h, 05h, 06h, 07h, 08h, 09h, 0Ah, 0Ch, 0Dh, 0Eh, 0Fh, 13h, 1003h | other graphics modes → explicit stop; see "Video mode 13h" below |
| INT 16h | 00h, 01h, 02h, 10h, 11h | wait / peek with ZF in the returned flags |
| INT 17h | 00h, 01h, 02h | 00h prints AL on the virtual printer; AH returns 50h, as in EMU8086 |
| INT 33h | 0000h, 0001h, 0002h, 0003h | mouse, see "Mouse" below; other functions → explicit stop |
| INT 11h, INT 12h | equipment word, 640 KB | |
| INT 15h | 86h wait | Run pauses for CX:DX µs |
| INT 1Ah | 00h tick count | host clock |
| INT 19h | reboot → stop | "program requested reboot. the emulator halted." |
| INT 00h, 01h, 03h, 04h | divide error, single-step, breakpoint, INTO | stop with a message unless the program installs a handler |
| anything else | — | stops with "INT nn … is not supported" |

Programs can install their own handlers with INT 21h/25h or by writing the IVT; the CPU then vectors to them.

## Video mode 13h (320×200, 256 colours)
Supported and verified (automated tests and a visual check). It follows real VGA behaviour
([ADR-007](adr/ADR-007-vga-mode-13h.md)).

| Feature | Status |
|---|---|
| `INT 10h AH=00h AL=13h`; back to text with `AL=03h` | supported: clears the picture to colour 0, records the mode at `0040:0049` |
| Direct writes to `A000:0000`, one byte per pixel at `y × 320 + x` | supported: the screen is drawn from this memory |
| `INT 10h/0Ch` put pixel, `0Dh` get pixel (AL colour, CX column, DX row) | supported in mode 13h; no range check, as on a VGA BIOS; explicit stop in a text mode |
| Colours | the default VGA palette; the DAC ports `3C8h`/`3C9h` are not emulated |
| Text in graphics mode: `INT 10h` 08h–0Ah, 0Eh, 13h; `INT 21h` 01h, 02h, 06h (output), 09h, 0Ah | supported: 40×25 cells of 8×8 pixels painted into the picture. `09h` and `13h` take the character colour from the low four bits of the attribute and the background from the high four; the others draw in colour 7 on 0 |
| Scrolling: `INT 10h` 06h/07h, and output past the last row | supported as on a VGA BIOS: moves the pixels, and `BH` is the fill colour |
| `INT 10h` 01h, 02h, 03h, 05h, 0Fh, `INT 16h`, `INT 21h` 07h/08h | supported |
| Step back, reset, **clear screen** | supported |

## Mouse (INT 33h)
The return values and coordinates were compared with EMU8086 4.08.

| Function (AX) | Behaviour |
|---|---|
| `0` reset | AX = FFFFh (mouse present), BX = 2 buttons; the position is kept |
| `1` show, `2` hide pointer | accepted; the browser's pointer is always visible, as in EMU8086 |
| `3` read | BX bit 0 = left button, bit 1 = right button; CX = column, DX = row |
| any other | explicit stop |

DX is always 0–199. CX is 0–639 in 80-column text, 0–319 in 40-column text and twice the pixel column (0–638) in
mode 13h, so divide it by 2 there. Outside the picture the position stays at the nearest edge.

Each time a program reads the mouse, the instruction limit of a Run starts again, so a loop that polls the mouse
keeps running.

## Port I/O
Compared with EMU8086 4.08. Each of the 65536 ports is a byte that keeps the last value written to it: `IN` returns
what `OUT` wrote, a word covers two ports (low byte first), and a port nobody has written reads 0. Step back restores
the ports. Reset and loading another program keep them, as in EMU8086; reloading the page clears them. Every `IN`
and `OUT` is logged in the debug window.

## Virtual devices
Open a device with `#start=program.exe#` or from **virtual devices** in the emulator. It stays open when the emulator
is closed.

| Device | Ports | Behaviour |
|---|---|---|
| `LED_Display.exe` | 199–200 | shows the word in port 199 as a signed number with five digits |
| `Traffic_Lights.exe` | 4–5 | a crossing with a red, yellow and green light on each road (bits 0–2 bottom, 3–5 right, 6–8 top, 9–11 left). The cars move by themselves and wait unless their light is green |
| `Simple.exe` | 110, 112–113 | boxes that write a byte to port 110 and a word to port 112 while you type, and boxes that show both ports. Numbers are decimal, or hexadecimal with an `h` at the end or `0x` in front |
| `Printer.exe` | 130 | prints each character written to the port and sets the port back to 0. Codes: 7 beep, 9 four new lines, 10 new line, 12 new page, 13 start of the line; 0 prints nothing. Characters above 127 are the Windows ones (128 is €), as in EMU8086 |
| `VGA_STATE.exe` | 3DAh | sets the port to 0 and 255 in turn, one second each, so that a program that waits for the vertical retrace (bit 3) goes on |
| `Thermometer.exe` | 125, 127 | port 125 holds the temperature as a signed byte, bit 0 of port 127 turns the heater on. The temperature rises a degree every 0.2 seconds with the heater on, up to 120, and otherwise goes a degree towards the air temperature every second. The program, the user (button) or both can switch the heater |
| `Stepper_motor.exe` | 7 | bits 0–2 turn on three magnets that pull a rotor with eight teeth; a turn has 32 steps. The motor sets bit 7 when it has moved, after 0.11 seconds. A command that comes earlier replaces the one before |
| `Robot.exe` | 9–11 | a robot on a map with walls and lamps. Commands in port 9: 1 step forward, 2 turn left, 3 turn right, 4 examine, 5 switch on a lamp, 6 switch off a lamp. Port 10 holds what was in front of it at the last 4: 0 nothing, 255 a wall or the edge, 7 a lamp that is on, 8 a lamp that is off. Port 11 is the status: bit 0 port 10 holds a result, bit 1 busy, bit 2 the command failed. A step takes 0.5 seconds, a turn 0.25. Choose the robot, the wall or the lamp and click on the map to edit it; the right button switches all lamps. The map is kept in the browser |

Each time a program uses a port of an open device, the instruction limit of a Run starts again, so a loop that waits
for a device keeps running.

Devices that you write yourself as Windows programs, and hardware interrupts (`c:\emu8086.hw`), cannot work in a browser.
