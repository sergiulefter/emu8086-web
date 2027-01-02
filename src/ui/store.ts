/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * Application state: in-page window manager, editor document, assembler
 * results and the emulator session. React components subscribe through
 * `useStore()` (useSyncExternalStore on a version counter).
 */
import { useSyncExternalStore } from 'react';
import { assemble } from '../assembler/assembler';
import { exeHeaderSize } from '../assembler/exe';
import type { AssembleResult } from '../assembler/types';
import { EmulatorSession, type SessionEvent } from '../debug/session';
import { hex4 } from '../debug/machine';
import { physical } from '../cpu/memory';
import { displayedRange } from '../devices/vga/mode13';
import { VIRTUAL_DEVICES, deviceByProgram, devicePorts, type DeviceId } from '../devices/virtual/list';
import { Printer } from '../devices/virtual/printer';
import { Robot, savedMap } from '../devices/virtual/robot';
import { StepperMotor } from '../devices/virtual/stepper';
import { Thermometer } from '../devices/virtual/thermometer';
import { VgaState } from '../devices/virtual/vgaState';
import { beep } from './sound';
import { DEFAULT_CONDITION, conditionTest, type StopCondition } from './stopCondition';

export type WinId =
  | 'editor' | 'emulator' | 'screen' | 'source' | 'viewer' | 'flags' | 'stack' | 'vars' | 'debug'
  | 'memory' | 'calculator' | 'convertor' | 'ascii' | 'options' | 'about' | 'status'
  | 'message' | 'symbols' | 'listing' | 'template' | 'lexflags' | 'goto' | 'find' | 'confirm' | 'condition' | 'params' | DeviceId;

export interface Win {
  id: WinId;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
}

export interface MessageBox {
  title: string;
  text: string;
  icon: 'stop' | 'info' | 'error' | 'warn';
  buttons?: { label: string; action?: () => void; default?: boolean }[];
}

export type Watch = { kind: 'reg'; name: string } | { kind: 'mem'; segment: number; offset: number };

export interface EditorApi {
  getText(): string;
  setText(text: string): void;
  gotoLine(line: number, col?: number): void;
  focus(): void;
  setDiagnostics(d: AssembleResult['diagnostics']): void;
  command(name: string): void;
}

const LAYOUT_KEY = '8086studio.layout.v1';
const DOC_KEY = '8086studio.document.v1';
const SETTINGS_KEY = '8086studio.settings.v1';
const ROBOT_KEY = '8086studio.robot.v1';

export const DEFAULT_SOURCE = `; You may customize this and other start-up templates;
; this is the emu8086-web COM template.

org 100h

; add your code here

ret
`;

export interface Settings {
  stepDelay: number;
  instructionLimit: number;
  screenFont: number;
  activateScreen: boolean;
  /** edit → advanced → show line numbers (on by default, as in EMU8086). */
  showLineNumbers: boolean;
  /** edit → advanced → display whitespace. */
  showWhitespace: boolean;
}

function viewport() {
  // The static information footer occupies space outside the application.
  // Default, restored and tiled windows must fit the actual application area.
  const root = typeof document !== 'undefined' ? document.getElementById('root') : null;
  const w = root?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1440);
  const h = (root?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 900)) - 30;
  return { w, h };
}

/** Default geometry, modelled on the EMU8086 4.08 reference layout. */
function defaultLayout(): Record<WinId, Omit<Win, 'id' | 'z' | 'open' | 'minimized' | 'maximized'>> {
  const { w: vw, h: vh } = viewport();
  const ew = Math.min(Math.max(vw - 24, 600), 1180);
  const eh = Math.min(Math.max(vh - 24, 400), 820);
  const emuW = Math.min(vw >= 1440 ? 680 : 660, vw - 20);
  const emuH = Math.min(520, vh - 20);
  // 80x25 cells of 9x16 pixels + 1px borders: the canvas is shown 1:1 when there is room
  const scrFull = 9 * 80 + 2;
  const scrH = Math.min(16 * 25 + 30 + 34 + 2, vh - 20);
  const center = (w: number, h: number) => ({ x: Math.max(10, (vw - w) / 2), y: Math.max(10, (vh - h) / 3), w, h });
  const emuY = Math.max(10, Math.min(vh - emuH - 12, 290));
  const emuRight = 16 + emuW + 6;
  const besideEmu = vw - emuRight - 6 >= 560;
  const scrX = besideEmu ? Math.max(emuRight, vw - scrFull - 6) : Math.max(10, vw - scrFull - 10);
  const scrW = Math.min(scrFull, vw - scrX - 6);
  return {
    editor: { x: 12, y: 12, w: ew, h: eh },
    emulator: { x: 16, y: emuY, w: emuW, h: emuH },
    screen: { x: scrX, y: Math.max(10, Math.min(vh - scrH - 10, emuY + 40)), w: scrW, h: scrH },
    source: { x: Math.max(10, Math.min(vw - 310, 740)), y: 56, w: 300, h: Math.max(150, Math.min(250, emuY + 30)) },
    viewer: { x: Math.max(10, vw - 268), y: 12, w: 256, h: 380 },
    flags: { x: Math.max(10, vw - 500), y: 90, w: 220, h: 240 },
    stack: { x: Math.max(10, vw - 740), y: 110, w: 210, h: 320 },
    vars: { x: Math.max(10, vw - 690), y: 450, w: 400, h: 240 },
    debug: { x: 160, y: 100, w: Math.min(720, vw - 20), h: 340 },
    memory: { x: 140, y: 80, w: 640, h: 380 },
    calculator: { x: 220, y: 120, w: 430, h: 280 },
    convertor: { x: 260, y: 140, w: 360, h: 280 },
    ascii: { x: 240, y: 90, w: 649, h: 430 }, // EMU8086 4.08 ascii codes: 8 x 80 px columns, 32 x 12 px rows
    options: center(420, 330),
    about: center(Math.min(440, vw - 20), vw < 460 ? Math.min(380, vh - 20) : 300),
    status: center(520, 330),
    message: center(380, 190),
    symbols: { x: 200, y: 110, w: 420, h: 300 },
    listing: { x: 180, y: 90, w: 620, h: 420 },
    template: center(470, 280),
    lexflags: { x: 260, y: 130, w: 400, h: 300 },
    goto: center(300, 140),
    find: center(400, 170),
    confirm: center(360, 170),
    condition: { x: Math.max(10, Math.min(182, vw - 430)), y: 182, w: 420, h: 114 }, // EMU8086 4.08
    params: center(363, 149),
    led: { x: Math.max(10, vw - 179), y: 12, w: 167, h: 104 },
    traffic: { x: Math.max(10, vw - 239), y: 122, w: 227, h: 288 },
    simple: { x: Math.max(10, vw - 284), y: 422, w: 272, h: 197 },
    // 33 characters fit on a line, as in EMU8086, beside the scroll bar
    printer: { x: Math.max(10, vw - 298), y: 122, w: 286, h: 372 },
    vga: { x: Math.max(10, vw - 172), y: 62, w: 160, h: 48 },
    thermometer: { x: Math.max(10, vw - 343), y: 12, w: 331, h: 565 },
    stepper: { x: Math.max(10, vw - 245), y: 122, w: 233, h: 222 },
    robot: { x: Math.max(10, vw - 312), y: 12, w: 300, h: 299 },
  };
}

export const WINDOW_TITLES: Record<WinId, string> = {
  editor: 'emu8086-web - assembler and microprocessor emulator',
  emulator: 'emulator',
  screen: 'emulator screen (80x25 chars)',
  source: 'original source code',
  viewer: 'extended value viewer',
  flags: 'flags',
  stack: 'stack',
  vars: 'variables',
  debug: 'debug log - debug.exe emulation',
  memory: 'Random Access Memory',
  calculator: 'calculator - expression evaluator',
  convertor: 'base convertor',
  ascii: 'ascii codes',
  options: 'options',
  about: 'about emu8086-web',
  status: 'assembler status',
  message: 'message',
  symbols: 'symbol table',
  listing: 'listing',
  template: 'choose code template',
  lexflags: 'lexical flag analyser',
  goto: 'go to line',
  find: 'find',
  confirm: 'message',
  condition: 'stop on condition',
  params: 'set command line parameters',
  led: 'LED display',
  traffic: 'Traffic Lights',
  simple: 'simple io test',
  printer: 'printer emulation',
  vga: 'VGA STATE',
  thermometer: 'thermometer & heater',
  stepper: 'stepper-motor',
  robot: 'robot',
};

/** Windows reachable from the task bar (dialogs are not listed). */
export const TASK_WINDOWS: WinId[] = [
  'editor', 'emulator', 'screen', 'source', 'viewer', 'flags', 'stack', 'vars', 'debug', 'memory',
  'calculator', 'convertor', 'ascii', 'symbols', 'listing', 'lexflags', 'condition',
  'led', 'traffic', 'simple', 'printer', 'vga', 'thermometer', 'stepper', 'robot',
];

/** Windows that are not resizable (as in EMU8086); a saved size from an older layout is ignored. */
const FIXED_SIZE = new Set<WinId>(['ascii', 'condition', 'params', 'led', 'traffic', 'simple', 'vga', 'thermometer', 'stepper', 'robot']);

function loadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode etc.) */
  }
}

export class AppStore {
  version = 0;
  wins: Record<WinId, Win>;
  active: WinId | null = 'editor';
  private zTop = 10;
  private listeners = new Set<() => void>();

  readonly session = new EmulatorSession();
  fileName = 'noname.asm';
  dirty = false;
  /** Initial editor text (the editor component owns the live document). */
  initialText: string;
  editor: EditorApi | null = null;
  /** Result of the last Compile/Emulate. */
  lastAssembly: AssembleResult | null = null;
  lastAssemblySource = '';
  statusLines: string[] = [];
  message: MessageBox | null = null;
  confirm: MessageBox | null = null;
  watch: Watch = { kind: 'reg', name: 'AX' };
  /**
   * Bytes selected by clicking the memory list (one byte) or the disassembly (the whole instruction),
   * used for breakpoint / run until / set CS:IP. EMU8086 paints them yellow and keeps them across steps.
   */
  selectedAddress: number | null = null;
  selectedLength = 1;
  /** Advances whenever an instruction executes; a selection made in the current epoch is "fresh". */
  viewEpoch = 0;
  private selectionEpoch = -1;
  memoryAnchor: { segment: number; offset: number } | null = null;
  disasmAnchor: { segment: number; offset: number } | null = null;
  settings: Settings;
  cursor = { line: 1, col: 1 };
  screenHadOutput = false;
  lastVideoVersion = -1;
  /** The source text that the loaded program was assembled from. */
  loadedSource = '';
  bookmarks: number[] = [];
  /** "Stop on condition"; it works while its window is open, as in EMU8086. */
  condition: StopCondition = DEFAULT_CONDITION;
  /** Virtual devices that do something by themselves, while their windows are open. */
  readonly devices: { printer?: Printer; vga?: VgaState; thermometer?: Thermometer; stepper?: StepperMotor; robot?: Robot } = {};

  constructor() {
    const layout = defaultLayout();
    const saved = loadJson<Partial<Record<WinId, Partial<Win>>>>(LAYOUT_KEY) ?? {};
    const { w: vw, h: vh } = viewport();
    this.wins = {} as Record<WinId, Win>;
    for (const id of Object.keys(layout) as WinId[]) {
      const s = saved[id];
      // fixed-size windows keep their designed size; only the saved position is restored
      const size = s && !FIXED_SIZE.has(id) ? { w: s.w, h: s.h } : {};
      const g = { ...layout[id], ...(s ? { x: s.x, y: s.y, ...size } : {}) } as Win;
      // keep restored windows reachable
      const min = FIXED_SIZE.has(id) ? { w: 0, h: 0 } : { w: 160, h: 80 };
      g.w = Math.min(Math.max(g.w ?? 200, min.w), Math.max(vw, 320));
      g.h = Math.min(Math.max(g.h ?? 120, min.h), Math.max(vh, 240));
      g.x = Math.min(Math.max(g.x ?? 10, -g.w + 80), vw - 80);
      g.y = Math.min(Math.max(g.y ?? 10, 0), vh - 30);
      this.wins[id] = { ...g, id, z: 1, open: id === 'editor', minimized: false, maximized: false };
    }
    this.wins.editor.z = this.zTop;
    const doc = loadJson<{ text: string; fileName: string }>(DOC_KEY);
    this.initialText = doc?.text ?? DEFAULT_SOURCE;
    this.fileName = doc?.fileName ?? 'noname.asm';
    const st = loadJson<Partial<Settings>>(SETTINGS_KEY) ?? {};
    this.settings = {
      stepDelay: st.stepDelay ?? 0,
      instructionLimit: st.instructionLimit ?? 5_000_000,
      screenFont: st.screenFont ?? 0,
      activateScreen: st.activateScreen ?? true,
      showLineNumbers: st.showLineNumbers ?? true,
      showWhitespace: st.showWhitespace ?? false,
    };
    this.session.stepDelay = this.settings.stepDelay;
    this.session.instructionLimit = this.settings.instructionLimit;
    this.session.subscribe(() => this.onSessionChange());
    this.session.onEvent((e) => this.onSessionEvent(e));
    this.session.machine.onPrint = () => this.showPrinter();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  emit(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  // ------------------------------------------------------------- windows
  open(id: WinId): void {
    const w = this.wins[id];
    w.open = true;
    w.minimized = false;
    this.connectDevice(id);
    if (id === 'condition') this.setCondition({});
    this.focus(id);
  }

  toggle(id: WinId): void {
    if (this.wins[id].open && !this.wins[id].minimized && this.active === id) this.close(id);
    else this.open(id);
  }

  focus(id: WinId): void {
    const w = this.wins[id];
    if (this.active === id && w.z === this.zTop) return;
    w.z = ++this.zTop;
    this.active = id;
    this.emit();
  }

  close(id: WinId): void {
    if (id === 'emulator') this.session.stop();
    this.disconnectDevice(id);
    const w = this.wins[id];
    w.open = false;
    w.minimized = false;
    w.maximized = false;
    if (id === 'condition') this.setCondition({});
    if (id === 'message') this.message = null;
    if (id === 'confirm') this.confirm = null;
    if (this.active === id) this.activateTopmost();
    this.emit();
  }

  minimize(id: WinId): void {
    this.wins[id].minimized = true;
    if (this.active === id) this.activateTopmost();
    this.emit();
  }

  toggleMaximize(id: WinId): void {
    this.wins[id].maximized = !this.wins[id].maximized;
    this.focus(id);
    this.emit();
  }

  private activateTopmost(): void {
    let best: Win | null = null;
    for (const w of Object.values(this.wins)) {
      if (w.open && !w.minimized && (!best || w.z > best.z)) best = w;
    }
    // A minimized editor must regain focus when restored, even if it was the last window.
    this.active = best?.id ?? null;
  }

  setGeometry(id: WinId, g: Partial<Pick<Win, 'x' | 'y' | 'w' | 'h'>>, persist = false): void {
    Object.assign(this.wins[id], g);
    if (persist) this.saveLayout();
    this.emit();
  }

  /** Size of the screen window in the text modes, kept while video mode 13h has fitted it to the picture. */
  private screenTextSize: { w: number; h: number } | null = null;

  /**
   * Sizes the screen window for the video mode, as EMU8086 4.08 does when the mode changes: in mode 13h
   * the window shrinks so the picture area is exactly `picture` (320x200), and back in a text mode it
   * returns to the size it had before. `chrome` is the window's size minus its picture area. Returns
   * false when nothing had to change.
   */
  fitScreen(graphics: boolean, chrome: { w: number; h: number }, picture: { w: number; h: number }): boolean {
    const w = this.wins.screen;
    if (graphics && !this.screenTextSize) {
      this.screenTextSize = { w: w.w, h: w.h };
      Object.assign(w, { w: chrome.w + picture.w, h: chrome.h + picture.h });
    } else if (!graphics && this.screenTextSize) {
      Object.assign(w, this.screenTextSize);
      this.screenTextSize = null;
    } else {
      return false;
    }
    this.emit();
    return true;
  }

  saveLayout(): void {
    const out: Partial<Record<WinId, Partial<Win>>> = {};
    for (const w of Object.values(this.wins)) {
      // the screen window is remembered at its text-mode size, not fitted to a graphics picture
      const size = w.id === 'screen' && this.screenTextSize ? this.screenTextSize : w;
      out[w.id] = { x: Math.round(w.x), y: Math.round(w.y), w: Math.round(size.w), h: Math.round(size.h) };
    }
    saveJson(LAYOUT_KEY, out);
  }

  resetLayout(): void {
    // the default size is a text-mode size; in mode 13h the screen window is fitted again
    this.screenTextSize = null;
    const layout = defaultLayout();
    for (const id of Object.keys(layout) as WinId[]) Object.assign(this.wins[id], layout[id], { maximized: false });
    this.saveLayout();
    this.emit();
  }

  cascade(): void {
    let i = 0;
    const order = Object.values(this.wins).filter((w) => w.open && !w.minimized).sort((a, b) => a.z - b.z);
    for (const w of order) {
      w.maximized = false;
      w.x = 12 + i * 26;
      w.y = 12 + i * 26;
      i++;
    }
    this.saveLayout();
    this.emit();
  }

  tile(): void {
    const { w: vw, h: vh } = viewport();
    const order = Object.values(this.wins).filter((w) => w.open && !w.minimized).sort((a, b) => a.z - b.z);
    const n = order.length;
    if (!n) return;
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const cw = Math.floor((vw - 8) / cols);
    const rh = Math.floor((vh - 8) / rows);
    order.forEach((w, k) => {
      w.maximized = false;
      w.x = 4 + (k % cols) * cw;
      w.y = 4 + Math.floor(k / cols) * rh;
      if (FIXED_SIZE.has(w.id)) {
        w.x = Math.max(0, Math.min(w.x, vw - w.w));
        w.y = Math.max(0, Math.min(w.y, vh - w.h));
      } else {
        w.w = cw - 4;
        w.h = rh - 4;
      }
    });
    // a tiled screen window keeps its tile when the program returns to a text mode
    if (this.screenTextSize && order.includes(this.wins.screen)) this.screenTextSize = { w: this.wins.screen.w, h: this.wins.screen.h };
    this.saveLayout();
    this.emit();
  }

  // ------------------------------------------------------------- dialogs
  showMessage(m: MessageBox): void {
    this.message = m;
    const w = this.wins.message;
    const { w: vw, h: vh } = viewport();
    const emu = this.wins.emulator;
    if (emu.open) {
      w.x = Math.min(Math.max(10, emu.x + 120), vw - w.w - 10);
      w.y = Math.min(Math.max(10, emu.y + 110), vh - w.h - 10);
    } else {
      w.x = (vw - w.w) / 2;
      w.y = (vh - w.h) / 3;
    }
    this.open('message');
  }

  askConfirm(m: MessageBox): void {
    this.confirm = m;
    this.open('confirm');
  }

  // ------------------------------------------------------------ document
  currentText(): string {
    return this.editor?.getText() ?? this.initialText;
  }

  persistDocument(): void {
    saveJson(DOC_KEY, { text: this.currentText(), fileName: this.fileName });
  }

  saveSettings(): void {
    saveJson(SETTINGS_KEY, this.settings);
  }

  setFileName(name: string): void {
    this.fileName = name;
    this.persistDocument();
    this.emit();
  }

  // ------------------------------------------------------------ assembler
  compile(): AssembleResult {
    const text = this.currentText();
    const result = assemble(text);
    this.lastAssembly = result;
    this.lastAssemblySource = text;
    this.editor?.setDiagnostics(result.diagnostics);
    const stem = this.fileName.replace(/\.[^.]*$/, '') || 'noname';
    const lines: string[] = [];
    if (result.ok) {
      lines.push({ com: '#make_COM# / ORG 100h detected', exe: 'creating EXE file (several segments).', bin: 'creating plain binary file (BIN).' }[result.outputType]);
      lines.push(`${stem}.${result.outputType} is assembled successfully into ${result.bytes.length + (result.exe ? exeHeaderSize(result.exe) : 0)} bytes.`);
      for (const n of result.notes) lines.push(n);
      for (const d of result.diagnostics) if (d.severity === 'warning') lines.push(`(${d.line}) warning: ${d.message}`);
    } else {
      lines.push('there are errors!');
      lines.push('executable file is not created!');
    }
    this.statusLines = lines;
    this.emit();
    return result;
  }

  /** Compile and load in the emulator (F5). On errors, shows the assembler status dialog instead. */
  emulate(): boolean {
    const result = this.compile();
    if (!result.ok) {
      this.open('status');
      return false;
    }
    this.loadedSource = this.lastAssemblySource;
    this.session.load(result, this.fileName);
    this.selectedAddress = null;
    this.memoryAnchor = null;
    this.disasmAnchor = null;
    this.screenHadOutput = false;
    this.lastVideoVersion = -1;
    this.wins.emulator.open = true;
    this.wins.source.open = true;
    this.wins.source.minimized = false;
    this.focus('source');
    this.open('emulator');
    if (this.wins.message.open) this.close('message');
    this.startDevices(result.devices);
    return true;
  }

  private connectDevice(id: WinId): void {
    const { ports } = this.session.machine;
    const { devices } = this;
    ports.connect(devicePorts(id), true);
    if (id === 'printer') {
      // borders and scroll bar of the paper take 21 pixels, a character 8
      const columns = () => Math.max(1, Math.floor((this.wins.printer.w - 21) / 8));
      devices.printer ??= new Printer(ports, columns, () => beep(300, 20));
    }
    if (id === 'vga') devices.vga ??= new VgaState(ports);
    if (id === 'thermometer') devices.thermometer ??= new Thermometer(ports, () => this.emit());
    if (id === 'stepper') devices.stepper ??= new StepperMotor(ports, () => this.emit());
    if (id === 'robot') {
      const robot = devices.robot ??= new Robot(ports, savedMap(loadJson(ROBOT_KEY)), () => {
        saveJson(ROBOT_KEY, robot.map);
        this.emit();
      });
    }
  }

  private disconnectDevice(id: WinId): void {
    this.session.machine.ports.connect(devicePorts(id), false);
    if (id === 'printer' || id === 'vga' || id === 'thermometer' || id === 'stepper' || id === 'robot') {
      this.devices[id]?.close();
      delete this.devices[id];
    }
  }

  /** DOS and BIOS services print on the virtual printer: opens it above the active window, which stays active. */
  private showPrinter(): void {
    if (this.devices.printer) return;
    const { active } = this;
    this.open('printer');
    this.active = active;
  }

  /** Changes the "stop on condition" window, and the test that runs after every instruction. */
  setCondition(c: Partial<StopCondition>): void {
    const m = this.session.machine;
    this.condition = { ...this.condition, ...c };
    m.stopWhen = this.wins.condition.open ? conditionTest(m, this.condition) : null;
    m.conditionMet = false;
    this.emit();
  }

  /** Opens the virtual devices a program names with `#start=…#`, above the emulator, which stays the active window. */
  private startDevices(programs: string[]): void {
    const unknown: string[] = [];
    for (const program of programs) {
      const id = deviceByProgram(program);
      if (id) this.open(id);
      else unknown.push(`#start=${program}#`);
    }
    this.active = 'emulator';
    this.emit();
    if (unknown.length) {
      const available = VIRTUAL_DEVICES.map((d) => d.program).join(', ');
      this.showMessage({
        title: 'message', icon: 'info',
        text: `${unknown.join('\n')}\ncannot start this device.\n\navailable: ${available}`,
      });
    }
  }

  // ------------------------------------------------------------ emulator
  private lastCount = -1;

  private onSessionChange(): void {
    const m = this.session.machine;
    if (m.cpu.instructionCount !== this.lastCount) {
      this.lastCount = m.cpu.instructionCount;
      // After every executed instruction both lists and their address boxes return to CS:IP (EMU8086 4.08).
      this.disasmAnchor = null;
      this.memoryAnchor = null;
      this.viewEpoch++;
    }
    // Bring the virtual screen forward when the program writes to video memory (EMU8086 ACTIVATE_SCREEN).
    // In video mode 13h that is the picture at A000h, otherwise the text pages at B800h.
    if (m.mem.isDirty(...displayedRange(m.mem))) {
      m.mem.clearDirty();
      if (this.session.machine.cpu.instructionCount > 0) {
        if (!this.screenHadOutput && this.settings.activateScreen && !this.wins.screen.open) {
          this.wins.screen.open = true;
          this.wins.screen.minimized = false;
          this.wins.screen.z = ++this.zTop;
        }
        this.screenHadOutput = true;
      }
    } else {
      m.mem.clearDirty();
    }
    this.emit();
  }

  private onSessionEvent(e: SessionEvent): void {
    const m = this.session.machine;
    const where = `${hex4(m.cpu.sregs[1])}:${hex4(m.cpu.ip)}`;
    switch (e.kind) {
      case 'stop': {
        const s = e.stop;
        if (this.screenHadOutput && this.settings.activateScreen) {
          this.wins.screen.open = true;
          this.wins.screen.minimized = false;
          this.wins.screen.z = ++this.zTop;
        }
        const text = s.reason === 'exit'
          ? 'PROGRAM HAS RETURNED CONTROL\nTO THE OPERATING SYSTEM' + (s.exitCode ? `\n\n(exit code ${hex2(s.exitCode)}h)` : '')
          : s.reason === 'halt' ? s.message
            : `${s.message}\n\nCS:IP = ${where}`;
        this.showMessage({ title: 'message', text, icon: s.reason === 'exit' || s.reason === 'halt' ? 'stop' : 'error' });
        break;
      }
      case 'breakpoint':
        this.showMessage({ title: 'message', text: `break point encountered at: ${e.address}`, icon: 'info' });
        break;
      case 'condition': // its window turns red
        this.wins.condition.minimized = false;
        break;
      case 'until':
        break;
      case 'limit':
        this.showMessage({
          title: 'message',
          icon: 'warn',
          text: `execution limit reached: ${e.count.toLocaleString('en-US')} instructions were executed by this run.\n\nThe program may be in an endless loop. CPU state is shown in the emulator (CS:IP = ${where}).\nPress run to continue, or change the limit in options.`,
        });
        break;
    }
  }

  setWatch(w: Watch): void {
    this.watch = w;
    this.open('viewer');
  }

  selectAddress(addr: number | null, length = 1): void {
    this.selectedAddress = addr;
    this.selectedLength = Math.max(1, length);
    this.selectionEpoch = this.viewEpoch;
    this.emit();
  }

  /**
   * True until the next executed instruction. While fresh, EMU8086's address boxes show the selection
   * and the source window marks its line; after a step they return to CS:IP, the yellow bytes stay.
   */
  selectionFresh(): boolean {
    return this.selectedAddress !== null && this.selectionEpoch === this.viewEpoch;
  }

  isSelected(addr: number): boolean {
    const s = this.selectedAddress;
    return s !== null && ((addr - s) & 0xfffff) < this.selectedLength;
  }

  toggleBreakpointAt(addr: number): void {
    const bp = this.session.machine.breakpoints;
    if (bp.has(addr)) bp.delete(addr);
    else bp.add(addr);
    this.emit();
  }

  /** Physical address of the selected disassembly line, or CS:IP. */
  selectionOrIp(): number {
    const m = this.session.machine;
    return this.selectedAddress ?? physical(m.cpu.sregs[1], m.cpu.ip);
  }

  updateSettings(s: Partial<Settings>): void {
    Object.assign(this.settings, s);
    this.session.instructionLimit = this.settings.instructionLimit;
    if (s.stepDelay !== undefined) this.session.setStepDelay(s.stepDelay);
    this.saveSettings();
    this.emit();
  }
}

export function hex2(v: number): string {
  return (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

export const store = new AppStore();
if (typeof window !== 'undefined') (window as unknown as { __studio: AppStore }).__studio = store;

export function useStore(): AppStore {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}
