// Virtual devices. The rules for #start= and the port values were compared with EMU8086 4.08.
import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { EmulatorSession, type Scheduler, type SessionEvent } from '../../src/debug/session';
import { Ports } from '../../src/devices/ports';
import { ledText } from '../../src/devices/virtual/led';
import { VIRTUAL_DEVICES, deviceByProgram, devicePorts } from '../../src/devices/virtual/list';

const started = (...lines: string[]) => assemble([...lines, '#make_bin#', 'hlt'].join('\n')).devices;

describe('#start=', () => {
  it('names the devices to open, in order and once each', () => {
    expect(started('#start=led_display.exe#')).toEqual(['led_display.exe']);
    expect(started('#start = LED_Display.exe #')).toEqual(['LED_Display.exe']);
    expect(started('#START=led_display.exe# ; note')).toEqual(['led_display.exe']);
    expect(started('#start=thermometer.exe#', '#start=printer.exe#', '#start=printer.exe#')).toEqual(['thermometer.exe', 'printer.exe']);
  });

  it('needs the closing #, and names in comments or strings do not count', () => {
    const r = assemble('#start=led_display.exe\n#make_bin#\nhlt');
    expect(r.ok).toBe(true);
    expect(r.devices).toEqual([]);
    expect(r.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', line: 1 })]);
    expect(started('#start=#')).toEqual([]);
    expect(started('; uses led_display.exe', 'db "led_display.exe"')).toEqual([]);
  });

  it('finds a device by its full program name in any case', () => {
    expect(deviceByProgram('LED_DISPLAY.EXE')).toBe('led');
    for (const name of ['led_display', 'devices\\led_display.exe', '"led_display.exe"', 'nothere.exe']) expect(deviceByProgram(name)).toBeNull();
  });
});

it('no two devices share a port', () => {
  const all = VIRTUAL_DEVICES.flatMap((d) => d.ports);
  expect(new Set(all).size).toBe(all.length);
});

it('the LED display shows the signed word in port 199', () => {
  const ports = new Ports();
  const shown = (v: number) => {
    ports.output(199, v & 0xffff, true);
    return ledText(ports);
  };
  expect(ledText(ports)).toBe(' 00000');
  expect(shown(1234)).toBe(' 01234');
  expect(shown(-5678)).toBe('-05678');
  expect(shown(32767)).toBe(' 32767');
  expect(shown(-32768)).toBe('-32768');
  ports.output(200, 0, false);
  expect(ledText(ports)).toBe(' 00000');
});

describe('instruction limit', () => {
  /** Runs an endless loop that uses port 199 for some ticks and returns whether it still runs. */
  function loop(open: boolean, code = 'l: out 199, ax\ninc ax\njmp l') {
    const queue: (() => void)[] = [];
    let t = 0;
    const scheduler: Scheduler = { schedule: (fn) => queue.push(fn), cancel: () => { queue.length = 0; }, now: () => (t += 1) };
    const s = new EmulatorSession(scheduler);
    const events: SessionEvent[] = [];
    s.onEvent((e) => events.push(e));
    s.load(assemble(`org 100h\n${code}`), 'loop.asm');
    s.instructionLimit = 50_000;
    s.machine.ports.connect(devicePorts('led'), open);
    s.toggleRun();
    for (let i = 0; i < 40 && queue.length; i++) queue.shift()!();
    return { s, events };
  }

  it('does not stop a loop that uses an open device', () => {
    const { s, events } = loop(true);
    expect(s.runCount).toBeGreaterThan(100_000);
    expect(s.running).toBe(true);
    expect(events).toEqual([]);
  });

  it('still stops other endless loops', () => {
    expect(loop(false).events).toEqual([{ kind: 'limit', count: 50_000 }]);
    expect(loop(true, 'l: in al, 60h\njmp l').events).toEqual([{ kind: 'limit', count: 50_000 }]);
  });
});
