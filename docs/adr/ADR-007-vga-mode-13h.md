# ADR-007: VGA graphics mode 13h

**Status:** accepted. Verified by the automated tests and visually by the maintainer (2026-12-07, v2.1.0).
Screen window compared with EMU8086 4.08 (2026-12-07, v2.1.1).

## Decision
- `INT 10h AH=00h AL=13h` selects a 320×200 picture with 256 colours and one page. The picture is the 64 000 bytes
  of **emulated RAM at `A0000h`**, one byte per pixel, row by row: the pixel in column x of row y is at offset
  `y × 320 + x`. As in the text mode ([ADR-004](ADR-004-vga-text.md)) there is no separate buffer, so direct
  writes, `INT 10h/0Ch`, the memory window and the screen always agree.
- The current mode is the byte at `0040:0049`, as on a PC. Mode set also writes 40 columns and 25 rows to the BIOS
  data area and clears the picture to colour 0. Text memory at `B8000h` is left untouched. Because the mode and
  the pixels are ordinary memory writes, **Step Back needs no extra state** ([ADR-005](ADR-005-step-back.md)).
- `INT 10h/0Ch` (put pixel) and `0Dh` (get pixel) write and read that byte. They follow a real VGA BIOS: the offset
  is computed in 16 bits without a range check, so column 320 of row 0 is column 0 of row 1, and BH is ignored.
- Colours come from the palette a VGA loads with mode 13h: the 16 text colours, 16 greys, 216 hues and 8 black
  entries. It is fixed. The DAC ports `3C8h`/`3C9h` are not emulated, like every other port.
- The screen window draws the picture on a 320×200 canvas at the top left, one screen pixel per pixel and not
  scaled, as EMU8086 4.08 does; a larger window shows more black around it. A real monitor stretches mode 13h to
  4:3; the window does not. The window is titled `emulator screen (40x25 chars)(320x200 pixels)`, as in EMU8086.
- Like EMU8086, the screen window is resized when the mode changes: in mode 13h it shrinks so the picture area is
  exactly 320×200, and in a text mode (after a mode set, step back or reset) it returns to the size it had before.
  The saved layout keeps that text-mode size.
- **Text in graphics mode is not drawn.** `INT 10h` 06h–0Ah, 0Eh and 13h, and `INT 21h` 01h, 02h, 06h (output),
  09h and 0Ah stop with an explicit message while the mode is 13h. A real BIOS paints 8×8 glyphs into the picture;
  that needs a bitmap font the project does not ship. Cursor and keyboard services work as usual.
- Pixel services outside mode 13h, and every other graphics mode, stop with an explicit message.

- Mode set always clears the picture, also when AL bit 7 is set, as it does for the text modes.

## Verification
`tests/integration/graphics.test.ts` covers the mode set, both pixel services, direct writes, the palette, step
back, the explicit stops and both examples. `tests/e2e/graphics.spec.ts` checks the drawn canvas, the window and
its buttons in Chromium and Firefox. The maintainer checked the picture, the colours and the window by eye and
accepted the feature as complete ([verification report](../VERIFICATION_REPORT.md)).

## Consequences
Programs that draw with `INT 10h/0Ch` or by writing to `A000h`, wait for a key and return to text mode run
unchanged. Programs that print text over the picture or use the mouse stop with a message. Programs that change
the palette through the DAC ports keep the default colours, and a loop that waits for the vertical retrace on port
`3DAh` never ends, because ports without a device read 0; both are noted in the debug log.
