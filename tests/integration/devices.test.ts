// Virtual devices. The rules for #start= and the port values were compared with EMU8086 4.08.
import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { EmulatorSession, type Scheduler, type SessionEvent } from '../../src/debug/session';
import { Ports } from '../../src/devices/ports';
import { ledText } from '../../src/devices/virtual/led';
import { looksTooLarge, typedNumber } from '../../src/devices/virtual/simple';
import { TrafficCars, lights } from '../../src/devices/virtual/traffic';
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

describe('traffic lights', () => {
  const set = (word: number) => {
    const ports = new Ports();
    ports.output(4, word, true);
    return ports;
  };
  const drive = (cars: TrafficCars, ports: Ports, ticks: number) => {
    for (let i = 0; i < ticks; i++) cars.tick(ports);
    return { ...cars.at };
  };

  it('each road has red, yellow and green in three bits of port 4', () => {
    const ports = set(0b100_011_010_001);
    expect(lights(ports, 'bottom')).toEqual({ red: true, yellow: false, green: false });
    expect(lights(ports, 'right')).toEqual({ red: false, yellow: true, green: false });
    expect(lights(ports, 'top')).toEqual({ red: true, yellow: true, green: false });
    expect(lights(ports, 'left')).toEqual({ red: false, yellow: false, green: true });
  });

  it('without a green light every car stops where it stops in EMU8086', () => {
    const waiting = { bottom: 137, right: 165, top: 7, left: 27 };
    // lights off, red, yellow, red and yellow
    for (const word of [0, 0o1111, 0o2222, 0o3333]) {
      const cars = new TrafficCars();
      expect(drive(cars, set(word), 200)).toEqual(waiting);
      expect(drive(cars, set(word), 50)).toEqual(waiting);
    }
  });

  it('green lets only the car on that road go, also together with red', () => {
    const cars = new TrafficCars();
    const waiting = drive(cars, set(0), 200);
    expect(drive(cars, set(0b101_000_000_000), 4)).toEqual({ ...waiting, left: 47 });
    // past the light it drives on when the light turns red, and comes back to wait
    expect(drive(cars, set(0o1111), 1).left).toBe(52);
    expect(drive(cars, set(0o1111), 200)).toEqual(waiting);
  });

  it('with green lights the cars keep the distances measured in EMU8086', () => {
    const cars = new TrafficCars();
    const seen: string[] = [];
    for (let i = 0; i < 120; i++) seen.push(`${drive(cars, set(0o4444), 1).bottom} ${cars.at.top} ${cars.at.left}`);
    expect(seen).toContain('187 -3 -13');
  });
});

describe('simple i/o', () => {
  /** The byte that EMU8086 wrote to port 110 for each text. */
  const MEASURED: [string, number][] = [
    ['12', 0x0c], ['0A7h', 0xa7], ['A7h', 0xa7], ['A7', 0], ['0x1F', 0x1f], ['0X1f', 0x1f], ['0x', 0], ['0x1Fh', 0], ['255', 0xff],
    ['256', 0], ['300', 0x2c], ['1FFh', 0xff], ['-1', 0xff], ['1.5', 2], ['2.5', 2], ['1e2', 0x64], ['1e2h', 0xe2], ['1 2', 0x0c],
    [' 7', 7], ['&HFF', 0xff], ['&hff', 0xff], ['&O17', 0x0f], ['12abc', 0x0c], ['101b', 0x65], ['h', 0], ['', 0], ['+5', 5],
    ['2147483647', 0xff], ['-40000', 0xc0], ['.', 0], ['FFFFFFFFh', 0xff], ['1FFFFFFFFh', 0xff], ['0x123456789', 0x89],
  ];
  /** The same for the word in port 112. */
  const MEASURED_WORDS: [string, number][] = [
    ['4660', 0x1234], ['1234h', 0x1234], ['0xABCD', 0xabcd], ['65535', 0xffff], ['65536', 0], ['70000', 0x1170], ['12345h', 0x2345],
    ['-1', 0xffff], ['-32768', 0x8000], ['8000h', 0x8000], ['1e5', 0x86a0], ['FFFFFFFFFFh', 0xffff], ['', 0],
  ];

  it('reads the typed numbers as EMU8086 does', () => {
    const ports = new Ports();
    for (const [text, byte] of MEASURED) {
      ports.set(110, typedNumber(text)!, false);
      expect([text, ports.read8(110)]).toEqual([text, byte]);
    }
    for (const [text, word] of MEASURED_WORDS) {
      ports.set(112, typedNumber(text)!, true);
      expect([text, ports.read16(112)]).toEqual([text, word]);
    }
    expect(ports.read8(111)).toBe(0);
    for (const text of ['2147483648', '9999999999', '99999999999']) expect(typedNumber(text)).toBeNull();
  });

  it('marks numbers that do not fit', () => {
    expect(looksTooLarge('255', 0xff)).toBe(false);
    expect(looksTooLarge('256', 0xff)).toBe(true);
    expect(looksTooLarge('1FFh', 0xff)).toBe(false);
    expect(looksTooLarge('65536', 0xffff)).toBe(true);
  });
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
