# Verification report

**Date:** 2026-10-26
**Environment:** Linux, Node 22.23.1, Chromium (Playwright build 1248), Firefox (Playwright build)

## Summary

| Suite | Command | Result |
|---|---|---|
| Unit + integration (Vitest) | `npm test` | **332 / 332 passed** (including 15 SEO and 3 licence tests) |
| End-to-end, Chromium + Firefox (Playwright) | `npm run test:e2e` | **36 / 36 passed** (18 scenarios × 2 browsers) |
| Production build SEO check | `npm run build && npm run check:seo` | passed (metadata, JSON-LD, relative asset paths, robots.txt, sitemap.xml, social image) |
| CPU hardware conformance (SingleStepTests/8088 v2, every test of every file) | `npm run test:conformance` | **323 / 323 opcode files passed** |
| Type check | `npm run typecheck` | clean |
| Clean checkout | `git archive` → `npm ci` → typecheck → test → build | passed |
| Production build | `npm run build` | 1 JS bundle (~740 kB, ~234 kB gzip); no runtime network references |

## Acceptance tests

| ID | Pri. | Verified by | Result | Evidence |
|---|---|---|---|---|
| **T001** professor's H | P0 | `tests/integration/acceptance.test.ts` "T001…" (2 tests); `tests/e2e/acceptance.spec.ts` "T001…" | **PASS** | Source pasted unchanged; bytes `B8 00 B8 8E D8 B1 48 B5 0F BB 00 00 89 0F C3`; `AX=B800 CX=0F48 BX=0000 DS=B800`; `B8000h = 48 0F`; canvas cell (0,0) lit and (0,1) dark; RET → `0700:0000` (`INT 020h`) → `F400:0150` → exit at `F400:0154`, `SP=FFFA`; 9 instructions (7 + INT 20h + trap); screen kept. Screenshot `screenshots/02-professor-H-stepped.png` |
| **T002** diagonal HELLO | P0 | integration "T002…" (both fixtures); e2e "T002…" | **PASS** | Cells (0,0)…(4,4) = H E L L O, attribute `0F`; offsets 0, A2h, 144h, 1E6h, 288h hold `48 0F`, `45 0F`, `4C 0F`, `4C 0F`, `4F 0F`; screen text `H\n E\n  L\n   L\n    O`. Screenshot `screenshots/03-diagonal-HELLO-terminated.png` reproduces classroom photo REF-04, including the register values and memory rows |
| **T003** step synchronization | P0 | integration "T003…"; e2e "T003…" | **PASS** | After each step: AX=B800 → DS=B800 → CL=48 → CH=0F → BX=0 → `48 0F`; highlighted source line goes 3, 4, 7, 8, 9, 10, 12 (never `org` on line 1 or the comment on line 6); memory list shows `B8000: 48 072 H` |
| **T004a** RET → PSP → DOS | P0 | integration "T004 a)" | **PASS** | Image is just `C3`; RET goes to `IP=0000` where the disassembly is `INT 020h`; exit |
| **T004b** INT 21h/4Ch | P0 | integration "T004 b)" | **PASS** | Exit code 00h after 3 instructions; no loop |
| **T004c** HLT | P0 | integration + e2e "T004c" | **PASS** | Stop reason `halt`, message "the emulator is halted." (distinct from DOS exit) |
| **T005** syntax + diagnostics | P0 | integration "T005…" (5 tests); unit `assembler.test.ts`; e2e "T005/J4" | **PASS** | `0000_1111b`, `0B800h`, `'H'`, `041h`, `162` and mixed case all accepted; `0000_1112b` gives "invalid binary digit '2'" at line 2, col 17; unknown directive and unknown instruction are located; INT 21h/3Dh stops with an explicit "not supported" message; comment and string bytes are untouched |
| **T006** segmentation / little-endian | P0 | integration "T006…" (2 tests) | **PASS** | DS=B800, BX=2, CX=1E41 gives `B8002=41`, `B8003=1E`, and B8000/1 unchanged; a word at offset FFFFh wraps within the segment |
| **T007** UI windows | P0 | e2e "T007…", "menus…", "compile…", "new file…" | **PASS** | Editor, emulator, screen, source and viewer are visible together; drag moves by exactly (60, 40); focus raises z-order; resize from the corner; minimize, then restore from the task bar with CPU state intact; maximize/restore; close and reopen source with the highlight intact |
| **T008** robustness | P0 | integration "T008…"; session tests; e2e "T008/J5", "T008: execution limit", "T008: a failed compile…" | **PASS** | Endless loop runs in time-sliced batches; the UI responds during Run (flags window opens, status updates); Stop and Reset work; the instruction limit reports "execution limit reached: 100,000 instructions"; a failed reload shows errors and does not run the stale binary. Browser measurement: 5 M instructions in 1.45 s, worst UI round trip 46 ms |
| **T009** extended value viewer | P1 | e2e "T009…" | **PASS** | AX=00F7: H 00, L F7, bin 11110111, oct 367, unsigned 247, signed −9, ascii ≈, 16-bit 247/247; typing −2 in "signed 16" sets AX=FFFE |
| **T010** step back | P1 | integration "T010…" (3 tests) + ring-buffer tests; e2e "T010…" | **PASS** | Undoing the word write restores `20 07` and all registers; stepping forward again gives the identical state. Step back also works across DOS termination, the PSP INT 20h, console output and consumed keyboard input. Excluded: external edits and typed keys (ADR-005) |

User journeys J1–J5 are covered by T001/T003 (J1, J3), T002 (J2), T005 (J4) and T008
(J5).

## Additional checks

- **CPU conformance**:
  - All 323 opcode/group files of SingleStepTests/8088 v2 pass (revision `aea8448`, about 2.9 M tests, 89 s).
  - The suite's per-opcode undefined-flag masks are used. Beyond that, the masks are applied only to the FLAGS
    word pushed by a divide error.
  - The prefix-only files and the "undefined" encodings, which the suite itself marks as undefined, are skipped.
  - Reproduce with `npm run test:conformance` (all tests; `CONFORMANCE_LIMIT=n` samples n per file).
- **Assembler encodings**: 106 instruction forms are cross-checked against GNU objdump 2.46 (`-m i8086`) and
  frozen in `tests/unit/encodings.data.ts`. Disassembling each of them and assembling the text again
  reproduces the bytes.
- **Examples**: all 10 bundled examples and the COM/BIN/BOOT templates assemble and run to a normal exit, with
  scripted keyboard input (`tests/integration/examples.test.ts`).
- **Throughput**: 2.56 M instructions/s in Node with full step-back journaling on a write-heavy loop, and
  6.5 M/s without journaling.
- **Visual review**: compared side by side with REF-01 to REF-05 at 1440×900 (Chromium) and 1366×768 (Firefox).
  Screenshots are in `docs/screenshots/`. Known deviations are listed in `KNOWN_UI_DIFFERENCES.md`.

## Independent code review
A separate review pass hunted for correctness bugs in the assembler, DOS environment and debugger, and confirmed
each one by running it. It found 12 bugs. All are fixed and each is locked in by a test in
`tests/integration/review-regressions.test.ts`:

| # | Severity | Issue | Fix |
|---|---|---|---|
| 1 | wrong code | `mov cx, end_var - start_var` assembled as a memory load | variables are counted with their sign; a net-zero difference is an immediate |
| 2 | wrong emulation | `CALL` to a `PROC FAR` was near while its `RET` became `RETF` | emits `PUSH CS` + `CALL` (the MASM form) |
| 3 | wrong code | `alias EQU var` loaded the address instead of the memory | an EQU of a variable acts as that variable |
| 4 | wrong emulation | BIN `END label` entry was ignored by the loader | IP = load offset + (entry − origin) |
| 5 | false error | redefining with `=` never converged | each `=` statement is compared with its own previous value |
| 6 | false error | `RETF n` was rejected | supported (`CA iw`) |
| 7 | step back | undoing INT 21h/0Ch did not restore the flushed keys | a flush done by a service is journaled |
| 8 | debugger | retrying a waiting INT 21h/0Ah or 0Ch counted as a step | an unchanged retry no longer creates a new state |
| 9 | silent truncation | `add bx, 10005h` was accepted | 16-bit range check before choosing the `83` form |
| 10 | precedence | `NOT 1 + 1` = FFFFh | NOT now binds below + and −, as in MASM (FFFDh) |
| 11 | false error | `s equ 'hello'` | a string equate is a text equate |
| 12 | hang / memory | `db 65535 dup(65535 dup(0))` used about 2 GB of memory | aborts at once with "exceeds the 64 KB segment" |

The review also checked these and found them correct: negative displacements, forward references, every number
format, DUP and strings, segment overrides in every spelling, size inference, objdump agreement for all operand
forms, Jcc conversion boundaries, ORG gaps, INT 21h/0Ah editing, stacked-flag returns, teletype scrolling at the
bottom-right corner, INT 10h/13h, keyboard ring wrap, and exact step back across a full program. A 200 000-line
assembler fuzz run produced no crashes.

## Fixture paths
`fixtures/T001_professor_H.asm`, `T002_diagonal_HELLO.asm`, `T002b_classroom_HELLO.asm` (classroom listing
reconstruction), `T004a_ret_only.asm`, `T004b_int21_4c.asm`, `T004c_hlt.asm`, `T005_invalid_binary.asm`,
`T008_loop_forever.asm`, `hello_dos.asm`.

## Incremental verification: .RADIX (2026-10-31)

Environment: Windows, Node 22.23.2 (the installed patch version; the repository pin remains 22.23.1),
Vitest 5.0.5, Playwright 1.64.1, Chromium build 1248 and Firefox build 1555.
The earlier results above describe the original release and are not replaced by this incremental check.

Evidence:

- EMU8086's [4.02 release notes](https://raw.githubusercontent.com/surendrajat/emu8086/master/version.txt),
  lines 335–356, document sequential changes between bases 2, 16, 10 and 8; explicit suffix priority;
  and accepted/rejected hexadecimal spellings ending in B or D. Decimal base selectors are inferred from
  the documented transition directly from `.radix 2` to `.radix 16`.
- MASM's [`.RADIX` reference](https://learn.microsoft.com/en-us/cpp/assembler/masm/dot-radix) supplies the
  accepted range 2–16. EMU8086's notes do not establish its behavior for intermediate bases.

| Check | Command | Result |
|---|---|---|
| Full unit/integration suite | `npm test` | **381 / 381 passed**; optional hardware-conformance suite skipped |
| New radix-specific coverage | included above | **49 unit cases + 1 integration case passed** |
| Browser source paste, compile, step and exit | `npx playwright test tests/e2e/radix.spec.ts --workers=1` | **2 / 2 passed** (Chromium + Firefox) |
| Type check and production bundle | `npm run build` | passed |
| Built asset/metadata checks | `npm run check:seo` | passed |

The tests check emitted bytes for documented values and suffix examples; source-order base changes;
ORG, addresses, negative values, DUP, numeric/text equates and forward references across multiple passes;
invalid digits and selectors; comments, strings and source lines; fixed-hex BIN settings; and isolation
between assemblies and the debugger calculator. `fixtures/radix.asm` assigns the documented values to
separate registers, then exits through INT 21h/4Ch. Integration and browser tests run that fixture without
rewriting its numeric notation; the browser tests also verify the editor text is unchanged.

A pre-existing licence-test assumption about Unix line endings was corrected to accept Windows CRLF
as well; the licence contents are unchanged.

Limits: no original EMU8086 executable was run, so this is documentation-based compatibility verification,
not a differential test. Only numeric base selectors are implemented; selector expressions/symbols are
rejected. No claim is made about EMU8086's undocumented parsing behavior, and the hardware-conformance
suite and other browser scenarios were not rerun for this assembler-only feature.

## Incremental verification: #MEM (2026-10-31)

Environment: Windows, Node 22.23.2, Vitest 5.0.5, Playwright 1.64.1, Chromium build 1248 and Firefox build 1555.

Evidence:

- EMU8086's [compiler help](https://surendrajat.github.io/emu8086/documentation/compiler.html), lines 51–67,
  specifies hexadecimal physical/segment:offset addresses, two hex digits per byte, ignored spaces,
  and `-` between entries. Its physical-address and stack/HLT examples are covered directly.
- The [4.02 release notes](https://raw.githubusercontent.com/surendrajat/emu8086/master/version.txt),
  lines 212–222, describe #MEM as BIN-only and explain how the preset return address reaches HLT.
- The shipped [default.binf](https://raw.githubusercontent.com/surendrajat/emu8086/master/default.binf),
  lines 28–42, confirms that the default file is used when a program has no custom BINF and contains
  the stack/HLT memory entries. Explicit source memory presets replace those default memory entries.

| Check | Command | Result |
|---|---|---|
| Full unit/integration suite | `npm test` | **433 / 433 passed**; optional hardware-conformance suite skipped |
| New memory-preset coverage | included above | **44 unit cases + 8 integration cases passed** |
| Browser load, execution, Step Back, reset/reload, diagnostics | `npx playwright test tests/e2e/memoryPresets.spec.ts --workers=1` | **4 / 4 passed** (Chromium + Firefox) |
| Type check and production bundle | `npm run build` | passed |
| Built asset/metadata checks | `npm run check:seo` | passed |

The unit tests verify both documented examples, whitespace/case, fixed hexadecimal interpretation under
`.RADIX 2`, exact source positions, unchanged executable bytes/source lines, malformed or out-of-range
input, atomic parsing of each directive, the per-byte-string memory limit, COM diagnostics, and isolation
between assemblies. Integration tests verify the resulting words in AX/BX, video memory, the documented
RET-to-HLT path, reset/reload, exact Step Back over a write, custom interrupt-vector/handler initialization,
boot and relocated BIN images, and clearing presets when loading another program or unloading.
`fixtures/memory_presets.asm` runs unchanged in integration tests and both browsers; browser tests also
assert that the editor source remains unchanged and compilation errors block execution.

Limits: the original EMU8086 executable was not run. The original documentation does not fully define
overlap precedence, repeated #MEM directives, malformed-input diagnostics or boundary wrapping. This
implementation applies entries in source order after loading the image (later writes win), normalizes
logical addresses through the existing 20-bit memory bus, and advances byte streams through physical
memory with wrap at 1 MiB. Physical addresses outside `0`–`FFFFF`, segment/offset values exceeding 16 bits,
and individual byte strings larger than 1 MiB are rejected. These are tested implementation policies,
not independently verified EMU8086 behaviors. Canonical `#MEM=...#` syntax with the closing `#` is required.
External `.binf` sidecar import/export remains unsupported; raw `.bin` loading carries no source presets.
Other browser scenarios and CPU hardware conformance were not rerun for this feature.

## Directive UI review (2026-10-31)

Reviewed EMU8086's release notes, compiler/editor/emulator help, shipped configuration, and the actual
editor, compiler-status and emulator images. No dedicated .RADIX/#MEM controls were found in these
references; the documented interface is the existing source/compile/emulate/register/memory flow.
The added .RADIX help bullet and #MEM help paragraph were removed; repository documentation retains
the guidance. The pre-existing custom quick guide is now listed explicitly as a UI difference.
The BIN sentence retains "by default" for factual accuracy with custom presets.

The combined directive browser command
`npx playwright test tests/e2e/radix.spec.ts tests/e2e/memoryPresets.spec.ts --workers=1`
passed **6 / 6** cases across Chromium and Firefox. Production build/type check, SEO and whitespace checks
also passed. No assembler/loader behavior changed during this UI review, so the unit suite was not rerun.

See [research and source links](research/EMU8086_DIRECTIVE_UI_RESEARCH.md). The original executable was
not run, the screenshots have version limits, and exact directive-specific colors/error wording are
unverified. This review does not establish pixel-identical reproduction of the whole help system or app.

## Release verification: v1.1.0 (2026-10-31)

Environment: Windows, Node 22.23.2, Chromium build 1248 and Firefox build 1555. The repository's Node pin
remains 22.23.1. Package and lockfile versions are 1.1.0.

| Check | Command | Result |
|---|---|---|
| Full unit/integration suite | `npm test` | **433 / 433 passed** |
| Full Chromium/Firefox suite | `npm run test:e2e -- --workers=2` | **42 / 42 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built asset/metadata checks | `npm run check:seo` | passed |
| Whitespace | `git diff --check` | passed |

The full browser run initially exposed an older test comparing a CRLF fixture with LF-normalized editor
text. The browser fixture reader now normalizes only line endings before pasting/comparing source.
All 42 browser cases passed on the full rerun; assembly notation, instructions, strings and comments
remain unchanged. The optional CPU hardware-conformance suite was not rerun for this release.

## Release verification: v2.1.0, video mode 13h (2026-12-07)

Environment: Linux, Node 22.23.1, Vitest 5.0.5, Playwright 1.64.1, Chromium build 1248 and Firefox build 1555.
Package and lockfile versions are 2.1.0.

| Check | Command | Result |
|---|---|---|
| Full unit/integration suite | `npm test` | **521 / 521 passed**; optional hardware-conformance suite skipped |
| New graphics coverage | included above (`tests/integration/graphics.test.ts`) | **19 cases passed** |
| Full Chromium/Firefox suite | `npm run test:e2e` | **84 / 84 passed**, including 3 graphics scenarios × 2 browsers |
| Type check and production bundle | `npm run build` | passed |
| Built asset/metadata checks | `npm run check:seo` | passed |
| Whitespace | `git diff --check` | passed |
| Visual check | both graphics examples run in the emulator | **accepted by the maintainer** |

The integration tests check the mode byte and BIOS data area after `INT 10h AX=0013h`; that the picture is
cleared and text memory is kept; `INT 10h/0Ch` and `0Dh` at `row × 320 + column`; direct writes to `A000h`;
the default VGA palette, whose first 16 entries equal the text colours; exact step back of a pixel and of the
mode set; the return to text mode and reset; and the explicit stops for text services in mode 13h, pixel
services in a text mode and other graphics modes. Both bundled graphics examples are run to their key wait and
their pixels are compared. The browser tests read the drawn canvas pixels, the window title, the disabled
**change font** button, **clear screen** and the return to the 80×25 text screen.

The maintainer ran the feature, checked the picture, the colours and the screen window by eye, and accepted it
as complete. Design and behaviour are recorded in [ADR-007](adr/ADR-007-vga-mode-13h.md).

Limits: text is not drawn in graphics mode and the palette ports are not emulated; both are listed in
[known differences](KNOWN_UI_DIFFERENCES.md). The optional CPU hardware-conformance suite was not rerun,
because no CPU code changed.

## Release verification: v2.1.1, mode 13h screen window compared with EMU8086 4.08 (2026-12-07)

Environment: Windows 11, Node 22.23.1, Playwright with Chromium and Firefox, EMU8086 4.08.
Package and lockfile versions are 2.1.1.

| Check | Command | Result |
|---|---|---|
| Full unit/integration suite | `npm test` | **521 / 521 passed**; optional hardware-conformance suite skipped |
| Full Chromium/Firefox suite | `npm run test:e2e` | **86 / 86 passed**, including 4 graphics scenarios × 2 browsers |
| Type check and production bundle | `npm run build` | passed |
| Picture against EMU8086 4.08 | both graphics examples, 320×200 pictures compared pixel by pixel | **0 of 64 000 pixels differ** in each |

Both bundled graphics examples were run to their key wait in EMU8086 4.08 and in the production build. The pictures
are identical, including all 256 palette colours. The comparison found two differences in the screen window, both
fixed in this release: EMU8086 titles it `emulator screen (40x25 chars)(320x200 pixels)`, and it draws the picture
unscaled at the top left, sizing the window to fit the picture when the mode changes. **change font** is greyed out
in both, and both return to `emulator screen (80x25 chars)` after the key press.

Limits: back in a text mode the window returns to its previous size, where EMU8086 returns to its own text size; this
is listed in [known differences](KNOWN_UI_DIFFERENCES.md).

## Release verification for v2.1.2 — taskbar and window controls (2026-12-16)

The release was tested on Linux with Node 22.23.1. The production preview showed **emu8086-web 2.1.2** in
**Help → About**.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **521 / 521 passed**. The optional hardware-conformance suite was skipped. |
| Chromium and Firefox | `npm run test:e2e -- --workers=4` | **92 / 92 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

The browser tests restore the last minimised editor, check keyboard focus and continue typing into unsaved
code. They also verify that closed windows leave the taskbar, that reopening the emulator preserves the
instruction pointer, and that closing the emulator stops execution while minimising it keeps it running.

## Release verification for v3.0.0 — licensing and project information (2026-12-20)

Tested on Windows with Node 22.23.1.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **520 / 520 passed**. The optional hardware-conformance suite was skipped. |
| Chromium and Firefox | `npm run test:e2e -- --workers=4` | **96 / 96 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

In Chromium and Firefox, the local production build linked to the source repository and
`LICENSES.txt` from **Help → About**. The notice included the same source link, the author
credit and the GPLv3 text. The dialog content fit without scrolling at 1366 × 768.

## Release verification for v3.0.1 — GitHub release links (2026-12-21)

Tested on Windows with Node 22.23.1.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **520 / 520 passed**. The optional hardware-conformance suite was skipped. |
| Chromium and Firefox | `npm run test:e2e -- --workers=4` | **112 / 112 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

In Chromium and Firefox, the local production build made no GitHub request at startup.
Opening **Help → About** fetched the published release once and reopening the dialog reused
the cached result. A simulated matching release linked to its release notes and tagged changelog.
The browser suite also covered narrow screens, offline use, rate limits, missing releases,
invalid tags and disabled storage.

## Release verification for v3.1.0 — mouse, text in mode 13h and assembler fixes (2026-12-22)

Tested on Windows with Node 22.23.1 and TypeScript 7.1.2.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **565 / 565 passed**. The optional hardware-conformance suite was skipped. |
| Chromium and Firefox | `npm run test:e2e -- --workers=6` | **120 / 120 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

The assembler fixes are covered by executables compiled with EMU8086 4.08 (`fixtures/emu8086/`) and compared byte
for byte. Mouse coordinates, pictures with text in mode 13h, and the layout, colours and clicks of the ascii codes
window were compared with EMU8086 4.08 running on the same computer. The remaining differences are listed in
[known differences](KNOWN_UI_DIFFERENCES.md).

## Release verification for v3.1.1 — getting started and project descriptions (2026-12-23)

Tested on Windows with Node 22.23.1 and TypeScript 7.1.2.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **565 / 565 passed**. The optional hardware-conformance suite was skipped. |
| Chromium and Firefox | `npm run test:e2e -- --workers=6 --reporter=dot` | **120 / 120 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

The browser tests ran both guide programs and checked that the footer links stayed visible at a width of 320 pixels.

## Release verification for v3.2.0 — virtual devices (2026-12-28)

Tested on Windows with Node 22.23.1 and TypeScript 7.1.2.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **604 / 604 passed**. The optional hardware-conformance suite was skipped; the CPU code has not changed since v3.1.1. |
| Chromium and Firefox | `npm run test:e2e -- --workers=8` | **160 / 160 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

Each virtual device was compared with the one of EMU8086 4.08 running on the same computer: size, colours, port
values and speed. The example of each device was also run in EMU8086 4.08 with its own device. The tools of the
robot's map editor could not be operated there by the test scripts, so they follow the source code that comes with
EMU8086. In the production build all eight devices were open at the same time in Chromium and Firefox while one program
used all of them. The remaining differences are listed in [known differences](KNOWN_UI_DIFFERENCES.md).

## Release verification for v3.3.0 — EXE programs (2026-12-31)

Tested on Windows with Node 22.23.1 and TypeScript 7.1.2.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **646 / 646 passed**. The optional hardware-conformance suite was skipped; the CPU code has not changed since v3.1.1. |
| Chromium and Firefox | `npm run test:e2e -- --workers=8` | **162 / 162 passed** |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

66 programs were assembled with EMU8086 4.08 and with emu8086-web on the same computer. The files of 56 are the same
byte for byte, 39 of them EXE files with their header and relocations. The other 10 use code that EMU8086 builds wrongly
or that is not supported here; see [known differences](KNOWN_UI_DIFFERENCES.md#exe-programs). 25 of the programs are kept
in `fixtures/emu8086` as tests. The registers and memory at the start of an EXE program were read from inside a program
running in EMU8086. Its seven examples with segments run to the end here. In the production build both new EXE examples
were compiled, saved and run in Chromium and Firefox.

## Release verification for v3.4.0 — parameters, conditions and printing (2027-01-02)

Tested on Windows with Node 22.23.1 and TypeScript 7.1.2.

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **668 / 668 passed**. The optional hardware-conformance suite was skipped; the CPU code has not changed since v3.1.1. |
| Chromium and Firefox | `npm run test:e2e -- --workers=8` | **170 / 170 passed**. In an earlier run Firefox stopped responding at the end of one test (T007), which then passed 16 times out of 16. |
| Type check and production bundle | `npm run build` | passed |
| Built assets and metadata | `npm run check:seo` | passed |

The parameters dialog, the stop on condition window and the two printer services were compared with EMU8086 4.08 running
on the same computer: the bytes in the PSP, the instruction after which a run stops, signed and unsigned comparisons,
returned registers, and what reaches the printer port. Four programs with `LABEL` and `MOV` to a label, compiled there,
are kept in `fixtures/emu8086` and give the same files here. Of the 84 example programs of EMU8086, 78 now behave
correctly. Four of the others need file services, one needs a virtual floppy and one is written for FASM. The remaining
differences are listed in [known differences](KNOWN_UI_DIFFERENCES.md).
