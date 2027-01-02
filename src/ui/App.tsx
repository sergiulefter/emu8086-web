/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { useEffect, useRef, useState } from 'react';
import { store, useStore, TASK_WINDOWS, WINDOW_TITLES } from './store';
import * as A from './actions';
import { MenuPopup } from './Menu';
import { Icons } from './icons';
import { isMode13 } from '../devices/vga/mode13';
import { EditorWindow } from './windows/EditorWindow';
import { EmulatorWindow } from './windows/EmulatorWindow';
import { ScreenWindow, screenTitle } from './windows/ScreenWindow';
import {
  FlagsWindow, LexFlagsWindow, ListingWindow, MemoryWindow, SourceWindow, StackWindow, SymbolsWindow, ValueViewer, VarsWindow,
} from './windows/ToolWindows';
import {
  AboutDialog, ConditionWindow, ConfirmDialog, GotoDialog, MessageDialog, OptionsDialog, ParametersDialog, StatusDialog, TemplateDialog,
} from './windows/Dialogs';
import { AsciiWindow, CalculatorWindow, ConvertorWindow, DebugLogWindow } from './windows/Utilities';
import { LedDisplayWindow } from './windows/devices/LedDisplay';
import { PrinterWindow } from './windows/devices/Printer';
import { SimpleIoWindow } from './windows/devices/SimpleIo';
import { RobotWindow } from './windows/devices/Robot';
import { StepperMotorWindow } from './windows/devices/StepperMotor';
import { ThermometerWindow } from './windows/devices/Thermometer';
import { TrafficLightsWindow } from './windows/devices/TrafficLights';
import { VgaStateWindow } from './windows/devices/VgaState';

const TASK_ICONS: Partial<Record<string, () => React.ReactNode>> = {
  editor: () => <Icons.appEditor />,
  emulator: () => <Icons.appEmulator />,
  screen: () => <Icons.appScreen />,
  source: () => <Icons.appSource />,
  flags: () => <Icons.appFlags />,
  lexflags: () => <Icons.appLexFlags />,
  stack: () => <Icons.appStack />,
  vars: () => <Icons.appVars />,
  memory: () => <Icons.appMemory />,
  calculator: () => <Icons.appCalculator />,
  convertor: () => <Icons.appConvertor />,
  ascii: () => <Icons.appAscii />,
  debug: () => <Icons.appDebug />,
  condition: () => <Icons.appCondition />,
  led: () => <Icons.appLed />,
  traffic: () => <Icons.appTraffic />,
  simple: () => <Icons.appSimple />,
  printer: () => <Icons.appPrinter />,
  vga: () => <Icons.appVga />,
  thermometer: () => <Icons.appThermometer />,
  stepper: () => <Icons.appStepper />,
  robot: () => <Icons.appRobot />,
};

/** EMU8086 hotkeys (function keys are captured so the browser does not reload/help/fullscreen). */
function onGlobalKey(e: KeyboardEvent): void {
  const k = e.key;
  const fn = /^F\d+$/.test(k);
  if (!fn) {
    if (k === 'Escape' && store.wins.message.open && store.active === 'message') store.close('message');
    return;
  }
  const handled = (() => {
    if (k === 'F5' && !e.ctrlKey) { A.emulate(); return true; }
    if (k === 'F8' && e.ctrlKey) { A.runUntilSelected(); return true; }
    if (k === 'F8' && e.shiftKey) { A.stepOver(); return true; }
    if (k === 'F8') { A.singleStep(); return true; }
    if (k === 'F6') { A.stepBack(); return true; }
    if (k === 'F9') { A.toggleRun(); return true; }
    if (k === 'F4') { A.reload(); return true; }
    if (k === 'F7' && e.ctrlKey && e.shiftKey) { A.setCsIpToSelection(); return true; }
    if (k === 'F7') { A.showCurrentInstruction(); return true; }
    if (k === 'F11') { store.open('debug'); return true; }
    if (k === 'F1') { A.openHelp(); return true; }
    return false;
  })();
  if (handled) {
    e.preventDefault();
    e.stopPropagation();
  }
}

export function App() {
  const s = useStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const windowsRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    window.addEventListener('keydown', onGlobalKey, true);
    const onResize = () => store.emit();
    window.addEventListener('resize', onResize);
    const beforeUnload = () => store.persistDocument();
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('keydown', onGlobalKey, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);

  const m = s.session.machine;
  const tasks = TASK_WINDOWS.filter((id) => s.wins[id].open);
  const state = !m.program ? '' : s.session.running ? (m.waiting ? 'waiting for input' : 'running') : m.stopEvent ? 'terminated' : 'ready';

  return (
    <>
      <main className="desktop" aria-label="emu8086-web desktop">
        <EditorWindow />
        <EmulatorWindow />
        <SourceWindow />
        <ScreenWindow />
        <ValueViewer />
        <FlagsWindow />
        <LexFlagsWindow />
        <StackWindow />
        <VarsWindow />
        <SymbolsWindow />
        <ListingWindow />
        <MemoryWindow />
        <DebugLogWindow />
        <CalculatorWindow />
        <ConvertorWindow />
        <AsciiWindow />
        <ConditionWindow />
        <LedDisplayWindow />
        <TrafficLightsWindow />
        <SimpleIoWindow />
        <PrinterWindow />
        <VgaStateWindow />
        <ThermometerWindow />
        <StepperMotorWindow />
        <RobotWindow />
        <StatusDialog />
        <TemplateDialog />
        <GotoDialog />
        <OptionsDialog />
        <ParametersDialog />
        <AboutDialog />
        <MessageDialog />
        <ConfirmDialog />
      </main>
      <nav className="taskbar" aria-label="open windows">
        <button
          className="task"
          ref={windowsRef}
          title="window layout"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={(e) => {
            if (menu) { setMenu(null); return; }
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.top - 90 });
          }}
        >
          <span>windows ▴</span>
        </button>
        {tasks.map((id) => {
          const w = s.wins[id];
          const icon = TASK_ICONS[id]?.() ?? <Icons.appTool />;
          const title = id === 'emulator' && m.program ? `emulator: ${m.program.executableName}`
            : id === 'editor' ? `emu8086-web - ${s.fileName}`
              : id === 'screen' && isMode13(m.mem) ? screenTitle(m.env.screen.columns, m.env.screen.rows, true) : WINDOW_TITLES[id];
          return (
            <button
              key={id}
              className={`task ${w.minimized ? 'minimized' : s.active === id ? 'active' : ''}`}
              title={title}
              onClick={() => {
                if (!w.minimized && s.active === id) {
                  store.minimize(id);
                  return;
                }
                store.open(id);
                if (id === 'editor') {
                  // CodeMirror can take keyboard focus once the window is visible again.
                  requestAnimationFrame(() => {
                    if (store.active === 'editor') store.editor?.focus();
                  });
                }
              }}
            >
              {icon}
              <span>{title}</span>
            </button>
          );
        })}
        <span className="spacer" />
        {state && <span className="tb-status">emulator: {state}</span>}
      </nav>
      {menu && (
        <MenuPopup
          x={menu.x}
          y={menu.y}
          anchorRef={windowsRef}
          onClose={() => setMenu(null)}
          items={[
            { label: 'cascade', action: () => store.cascade() },
            { label: 'tile', action: () => store.tile() },
            'sep',
            { label: 'reset window layout', action: () => store.resetLayout() },
            'sep',
            {
              label: 'show',
              submenu: TASK_WINDOWS.map((id) => ({
                label: id === 'editor' ? 'source code editor' : WINDOW_TITLES[id],
                checked: s.wins[id].open && !s.wins[id].minimized,
                action: () => store.open(id),
              })),
            },
          ]}
        />
      )}
    </>
  );
}
