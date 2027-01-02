# Known differences from EMU8086 and limitations

emu8086-web reproduces the EMU8086 4.08 classroom workflow. It is not a byte-for-byte clone. This file lists
every known difference. "Not supported" always means the control is greyed out, or the action stops with an
explicit message.

## Deliberate differences
- **Host**: the application runs in a browser tab. The task bar at the bottom is an addition: in-page windows need
  somewhere to restore minimised windows from, and it also offers cascade, tile and reset layout.
- **Editor close button** minimises the editor instead of quitting, because the editor is the main window.
- **Comment/uncomment block** use Ctrl+Alt+Q / Ctrl+Alt+W. Browsers reserve Ctrl+W (close tab) and, on Linux,
  Ctrl+Q (quit).
- **F11**: some browsers use it for full screen before the page sees it. In that case use view → log and
  debug.exe emulation.
- **reload** assembles the current editor source again and restarts it. EMU8086 reloads the executable file from disk, which after a recompile amounts to the same thing.
  If the new source has errors, the old program is not run.
- **Break points**: several break points can be set. EMU8086 4.08 keeps a single one.
- **Emulator status line** (ready / running / waiting for keyboard input) at the bottom of the emulator window is
  an addition. It replaces EMU8086's separate "waiting for input" panel.
- **Keyboard buffer indicator** shows `n/15`, the real BIOS ring-buffer capacity. EMU8086 shows `n/16`.
- **Examples**: the example set is original (hello, add/subtract, sum, compare, bases, palindrome, simple i/o, video
  memory, graphics, virtual devices). EMU8086's own examples are proprietary and are not bundled.
- **Icons and artwork** are original drawings that keep EMU8086's motifs, colours and pixel style. EMU8086 icons are
  not copied: for example, the chip icons say `86`.
- **Options dialog** offers step delay, instruction limit per run, auto-show screen, screen font and window layout.
  It does not offer EMU8086's editor colour and font customisation.
- **Help**: F1, the help button and help → documentation and tutorials open EMU8086 4.08's own HTML
  documentation at `/documentation/` in a separate browser tab. A frame at the bottom shows
  the copyright notice and emu8086.com link. On the live site, Cloudflare serves the pages without the `.html`
  extension (`/documentation/help`). Because the documentation describes EMU8086 itself, some of what it covers is
  not available here: see this file and `SUPPORT_MATRIX.md`. help → check for an update only reports that the web
  version is always current. `.RADIX` and `#MEM` use source directives and the existing editor/emulator views;
  no feature-specific controls have been added. See `research/EMU8086_DIRECTIVE_UI_RESEARCH.md`.
- **Menus** list the same items as EMU8086 4.08. Items that cannot work in a browser are greyed out with a tooltip:
  keystroke macros, fasm, set output directory and the virtual drive. The file menu has no
  recent-files list and no exit item.
- **Fonts**: IBM VGA 8×14 stands in for the Windows "Terminal" font (cut to 8×12 in the ascii codes window, where
  some glyphs differ by a few pixels), and IBM VGA 9×16 is used for the screen (int10h.org, CC BY-SA 4.0).
  UI text uses Segoe UI or Tahoma when installed, otherwise a sans-serif fallback
  such as DejaVu Sans on Linux.

## Not supported yet (greyed out, or an explicit message)
- `#fasm#`, FPU instructions, linking several files into one program.
- EXE files made by other tools may need DOS or BIOS services that are missing here.
- INCLUDE can open only the bundled `emu8086.inc`: a browser has no folders, so your own include files are reported
  as not found. Macro error messages are worded differently from EMU8086's but appear on the same line.
- Graphics video modes other than 13h, the VGA palette ports, disk and file services (INT 13h, INT 21h 39h–57h).
- Virtual devices that you write yourself, virtual floppy drives, external debug.exe or command prompt, ALU and FPU windows,
  saving/loading emulator state, recent-file lists, check for update.
- Hardware interrupts (timer, keyboard IRQ). Programs read the keyboard through INT 16h or INT 21h, whose
  buffer is filled from the emulator screen.

## EXE programs
EMU8086 4.08 builds the same file for a program that uses only what works there. These cases differ, because EMU8086
builds a program that does not work, or refuses it:
- `CALL` reaches a FAR procedure in another segment, and `CALL FAR PTR` and `JMP FAR PTR` reach any label. EMU8086
  refuses the call and assembles a near jump, which goes to the wrong place. A near jump or call to another segment is
  an error here.
- Segment addresses in data (`DW data`, `DW SEG x`) are adjusted by the loader, and `DD label` is a far pointer.
  EMU8086 stores numbers that are not adjusted, and 0 as the segment of `DD label`.
- `PUSH data` and `ADD BX, data` use the long form. EMU8086 picks the short one for small numbers, which the loader then
  damages. It also adjusts the distance `data2 - data1`, which is a plain number.
- `ORG` inside a segment leaves a gap. EMU8086 overwrites part of the program.
- A COM program with `SEGMENT` can have one segment only, and its name is not a number: EMU8086 stores numbers that do
  not fit the place where the program is loaded.
- The brackets in `MOV AX, [data]`, with `data` a segment, are an error. EMU8086 ignores them.

## Behaviour notes
- `DQ` and `DT` are extras with a warning: EMU8086 4.08 rejects them, and stores one byte per value for
  `DQ n DUP(x)`. They follow MASM: a decimal number after `DT` is packed BCD, other numbers are binary. Real numbers
  are an error.
- `name LABEL type` makes a plain label and ignores the type, as in EMU8086, so `MOV AX, name` loads its offset.
  Use `[name]` to read the memory (EMU8086 loads the offset there too). `MOV name, 5` writes to memory.
  `WORD PTR name` gives the size, which EMU8086 ignores.
- **Command-line parameters** belong to COM and EXE programs, and stay until the page is reloaded. Without parameters the
  command tail is empty, where EMU8086 leaves one space after **cancel**. At most 126 characters
  reach the program.
- **INT 21h/05h** prints on the virtual printer through port 130, as in EMU8086. Here the printer opens by itself
  when it is closed; EMU8086 loses the text. **INT 17h/00h** prints there too, where EMU8086 only returns the status.
- **Stop on condition** behaves as in EMU8086: it is checked after every instruction while its window is open. Here an
  address can also have registers or the name of a variable, and a wrong expression turns the note below it red.
- Single-stepping follows EMU8086 4.08 step for step (recorded from its debug.exe emulation, see
  `fixtures/traces`): a prefix such as `REPE` or `ES:` is its own step, and a REP string instruction does one
  iteration per step. Registers and flags, including the ones the 8086 leaves undefined, match at every recorded
  step. Three display bugs of EMU8086's debug log are deliberately not copied, because the program runs the same:
  - right after an INT returns, short-jump targets are shown 100h too high (`JMP 020Ah` for a jump to 010Ah);
  - the value note of `[BX + DI] + disp16` uses a wrong address;
  - that note says `DS:` for `[BP]` operands. We write `DS:` too, but read the value from SS like the CPU.
- A port reads back the last value written to it, or 0, as in EMU8086. EMU8086 keeps the ports in a file, so they
  outlive the program; here they are cleared when the page is reloaded.
- `#MEM` source directives are honored for BIN/boot programs. External `.binf` sidecars are not imported or
  exported, so open the original `.asm` source to retain its memory presets. COM use is rejected explicitly.
- `CX` holds the program size when a COM program starts. This follows 4.08 screenshots; there is no explicit
  documentation for it.
- At startup and after INT 10h AH=00h (set video mode), video memory holds NUL characters with attribute `07h`, as in
  EMU8086 4.08: untouched cells read `00 07`.
- Attribute bit 7 means a bright background. Blinking is not emulated, as in EMU8086.
- Video mode 13h follows a real VGA: values 0–255 use the default VGA palette, `INT 10h/0Ch` has no range check
  (column 320 continues on the next row), every mode set clears the picture. As in EMU8086 the picture is
  drawn unscaled at the top left of a window titled `emulator screen (40x25 chars)(320x200 pixels)`. As in EMU8086 the
  window shrinks to fit the picture when the mode changes to 13h. Back in a text mode it returns to the size it had
  before, where EMU8086 returns to its own text size; the saved layout keeps the text size. See
  [ADR-007](adr/ADR-007-vga-mode-13h.md).
- Text in video mode 13h has the same positions and colours as in EMU8086, with these differences:
  - the characters are IBM's 8×8 VGA set; EMU8086's differ from it by a few pixels in 97 of the 256 characters;
  - output past the last row, and `INT 10h` 06h/07h, scroll the picture as a VGA BIOS does. EMU8086 leaves the
    picture as it is and prints over the last row;
  - `INT 10h/08h` recognises the character in the picture, where EMU8086 always returns 0;
  - when `INT 10h/09h` or `0Ah` repeats a character past the right edge, it continues on the next row. EMU8086
    continues one pixel line lower.
- After a character in the last column the cursor is already on the next row. EMU8086 reports column 80 (or 40)
  until the next character is printed. The text lands in the same place, except that a character in the bottom right
  corner scrolls the screen at once.
- INT 33h function 0 returns 2 mouse buttons in BX, where EMU8086 returns the number of buttons Windows reports.
- In video mode 13h the **change font** button is greyed out, no cursor is drawn, and **clear screen** sets every
  pixel to colour 0.
- **Virtual devices** are drawn by us with the size, colours and behaviour of EMU8086's. EMU8086's devices look at
  their port only every 20 to 300 ms and miss what is written in between; here they react to every `OUT` at once,
  except where that interval is the speed of the device (thermometer, stepper motor).
  The label in `Simple.exe` that tells how often it reads the ports says so.
- `Robot.exe` obeys every command. EMU8086's robot ignores a command that is the same as the one before it, and goes back
  to its old direction at a lamp command after it has turned left from facing down, or right from facing right.
- The paper of `Printer.exe` scrolls when it is full and keeps the last 2000 lines. EMU8086 prints below the edge of the
  window, where the text is lost, and also loses the character at the right edge before it starts a new line.
- Step Back does not undo external events: keys typed, mouse movement, numbers typed in a virtual device, printed characters, what the robot did, *clear screen*, or edits made in the register,
  memory, flags and variables windows. History holds 50 000 steps.
- Each Run is limited to 5 000 000 instructions by default, counted from the last time the program read the mouse
  or used a virtual device (configurable in options, or unlimited). EMU8086 has no such limit; the limit keeps runaway loops from running indefinitely.
- Window positions are not pixel-identical to EMU8086. Default sizes are chosen for 1366×768 and 1440×900.
