# emu8086-web — Online 8086 Emulator & Assembler

**[Open the emulator](https://emu8086.sergiulefter.com/)** · [Getting started](https://emu8086.sergiulefter.com/guide/) · [Compatibility](#compatibility)

emu8086-web brings the familiar EMU8086 interface to your browser. Write, assemble, run and debug
Intel 8086 programs for free, without installing software or creating an account.

I built it for students who use EMU8086 in class and want to run their programs on Linux or macOS
without setting up Windows, Wine or a virtual machine. The files you open stay on your computer.

![emu8086-web debugger paused at RET with the screen showing “Hello from emu8086-web!” and “2 + 3 = 5”](docs/screenshots/07-hello-debugger.png)

## Your first program

Open the emulator and paste this program into the editor.

```asm
org 100h
mov ax, 2
add ax, 3
ret
```

1. Press **F5** to assemble the program and load it into the debugger.
2. Press **F8** twice. Watch AX change to `0002` and then `0005`.
3. Press **F9** to finish. The final `ret` returns control to DOS.

For more programs, open the **examples** menu or drag an `.asm` file into the editor.
The emulator's **Load** button accepts raw `.com` and `.bin` files.

## Debugging

- Set breakpoints, step over a procedure or slow down execution with the step delay.
- Press **F6** to undo an instruction, including its effects on memory, screen output and keyboard input.
- Inspect and edit registers, flags, memory, stack entries and variables. Double-click a register
  or memory byte to see the same value in different number systems.
- Compare the highlighted source line with the disassembly. Use the symbol table, listing and
  debug.exe-style command window to investigate a program.
- Watch writes to `B800:0000` appear on the 80×25 text screen. In VGA mode 13h, draw pixels
  at `A000:0000` or with BIOS interrupt `INT 10h`.

| Key | Action | Key | Action |
|---|---|---|---|
| F5 | compile and load in emulator | F9 | run / stop |
| F8 | single step | Shift+F8 | step over |
| F6 | step back | Ctrl+F8 | run until selected line |
| F4 | reload | F7 | show current instruction |
| F11 | debug log (debug.exe commands) | F1 | EMU8086 documentation (opens /documentation/) |

Click a minimised window on the task bar to restore it. **X** closes the window and removes its task bar button.
The code editor is the one exception. Its **X** minimises it so your code stays accessible. Closing the emulator
stops execution. Use **windows → show** to reopen a closed window. The **windows** menu also lets you cascade
or tile windows and reset the layout. The app saves the layout and your current source in browser storage.

## Virtual devices

Programs can control the eight devices that come with EMU8086 4.08 through I/O ports: a robot, traffic lights,
a stepper motor, a thermometer with a heater, an LED display, a printer, simple I/O and VGA state.

![Virtual devices beside the running emulator: a robot on its map, traffic lights with cars, a thermometer, a stepper motor, a printer and an LED display that shows the temperature](docs/screenshots/08-virtual-devices.png)

This program opens the LED display and shows a number on it.

```asm
#start=led_display.exe#
org 100h
mov ax, 1234
out 199, ax
ret
```

You can also open a device from the **virtual devices** menu of the emulator. The **examples** menu has a program for
each one, and the [support matrix](docs/SUPPORT_MATRIX.md#virtual-devices) lists their ports and commands.

## Compatibility

This is an independent implementation inspired by EMU8086 4.08, with no affiliation to the original project.
It targets coursework programs and emulates selected DOS and BIOS services.

| Area | Supported | Limits |
| --- | --- | --- |
| Programs | DOS COM (`org 100h`), EXE with segments or `.model`, `.data`, `.code`, BIN and boot images | One source file per program, no command-line parameters |
| Assembler | EMU8086/MASM-style syntax, labels, procedures, macros and `LOCAL` | `INCLUDE` loads only the bundled `emu8086.inc` |
| DOS and BIOS | Text output, keyboard and mouse input, common interrupt services | No file or disk services |
| Virtual devices | All eight devices of EMU8086 4.08 | No devices written by yourself, and no hardware interrupts |
| Display | Colour text and 320×200 graphics in 256 colours | Mode 13h is the only graphics mode |

The CPU implementation passed all 323 opcode files in the SingleStepTests/8088 suite, which uses
traces recorded on real hardware. See the [verification report](docs/VERIFICATION_REPORT.md),
[support matrix](docs/SUPPORT_MATRIX.md) and [known differences](docs/KNOWN_UI_DIFFERENCES.md).

Use a modern desktop browser with JavaScript enabled on Linux, macOS, Windows or ChromeOS.
The window layout works best with a keyboard and a display of at least 1366×768.
The [guide](https://emu8086.sergiulefter.com/guide/) also works on phones.

## GitHub REST API integration

Open **Help → About** to see the latest published release. If it matches your build, click
the version number for release notes. Otherwise the latest release appears beside the running
version. **Changelog** opens the history at that release.

Opening About checks GitHub’s public [latest release endpoint](https://api.github.com/repos/sergiulefter/emu8086-web/releases/latest)
without credentials. No program text or files are sent. The browser caches the tag for an hour.
If GitHub is unavailable, rate-limited or has no published release, About keeps the local version
and a **Releases** link. Failed checks are cached briefly to avoid repeated requests.

## Run it locally

Requirements: **Node.js 22.12 or newer** and npm. Node 22 LTS was used for testing.

```bash
npm install
npm run dev
```

Open **http://localhost:5173** in Firefox or Chrome. After `npm install`, the emulator works offline.

To serve the optimised build instead:

```bash
npm run build
npm run preview        # http://localhost:4173
```

## Tests

```bash
npm test                 # unit + integration tests (Vitest): assembler, CPU, DOS, acceptance T001–T010, SEO files
npx playwright install chromium firefox   # once, downloads browsers for the UI tests
npm run test:e2e         # browser tests in Chromium and Firefox (starts its own dev server)
npm run check:seo        # checks the production build in dist/ (run after npm run build)
npm run test:conformance # optional: downloads ~730 MB of hardware-captured 8088 tests and runs them all
npm run typecheck
```

[docs/VERIFICATION_REPORT.md](docs/VERIFICATION_REPORT.md) lists the latest results.

## Documentation

- [Deployment and hosting](docs/DEPLOYMENT.md)
- [Architecture overview](docs/ARCHITECTURE.md) and [design decisions](docs/adr/)
- [Example programs](src/examples/index.ts) and [test fixtures](fixtures/)
- [UI controls](docs/UI_CONTROL_INVENTORY.md) and [implementation evidence](docs/UI_EVIDENCE_MATRIX.md)
- [Original EMU8086 4.08 help and tutorials](https://emu8086.sergiulefter.com/documentation/)
  (Copyright © 2015 by [EMU8086.COM](http://www.emu8086.com)) and [research notes](docs/research/EMU8086_DOC_RESEARCH.md)
- [Changelog](CHANGELOG.md)

## License

Copyright © 2026 Sergiu Lefter. Original project code is licensed under the
[GNU General Public License, version 3 only](LICENSE) (GPL-3.0-only).
See the [section 7 terms](ADDITIONAL_TERMS.md) for attribution and identification
of modified versions. You can host, modify and redistribute the project under
these terms. When serving the built app, provide access to the matching source.

Read the [contribution terms](CONTRIBUTING.md) before submitting a pull request.
The bundled EMU8086 materials, classroom examples, fonts and dependencies retain
their own terms. See [third-party notices](docs/THIRD_PARTY_NOTICES.md) and
the `LICENSES.txt` included in each production build.
