// Virtual devices. The rules for #start= and the port values were compared with EMU8086 4.08.
import { describe, expect, it, vi } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { EmulatorSession, type Scheduler, type SessionEvent } from '../../src/debug/session';
import { Ports } from '../../src/devices/ports';
import { ledText } from '../../src/devices/virtual/led';
import { Printer } from '../../src/devices/virtual/printer';
import { StepperMotor } from '../../src/devices/virtual/stepper';
import { Thermometer } from '../../src/devices/virtual/thermometer';
import { VgaState } from '../../src/devices/virtual/vgaState';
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

describe('printer', () => {
  function printer(columns = 33) {
    const ports = new Ports();
    let bells = 0;
    const p = new Printer(ports, () => columns, () => { bells++; });
    const print = (...parts: (string | number)[]) => {
      for (const part of parts) {
        for (const code of typeof part === 'number' ? [part] : Array.from(part, (c) => c.charCodeAt(0))) {
          ports.output(130, code, false);
          expect(ports.read8(130)).toBe(0);
        }
      }
      return p.lines;
    };
    return { ports, p, print, bells: () => bells };
  }

  // the same bytes were printed on EMU8086's printer
  it('handles the control codes like EMU8086', () => {
    expect(printer().print('SAB', 10, 'CD', 13, 'x', 9, 'T', 8, 'B', 10, 'ABCDE', 13, '  Z')).toEqual(['SAB', 'xD', '', '', '', 'T\u25afB', '  ZDE']);
    const { p, print, bells } = printer();
    expect(print('old', 7, 12, 'new', 7)).toEqual(['new']);
    expect(bells()).toBe(2);
    p.newPage();
    expect(print('x')).toEqual(['x']);
  });

  it('prints Windows characters and boxes for control codes', () => {
    expect(printer().print(1, 27, 65, 127, 128, 163, 201, 233, 255)).toEqual(['\u25af\u25afA\u25af€£Ééÿ']);
  });

  it('starts a new line when the paper is full, but not before a new line code', () => {
    expect(printer(5).print('abcdefg')).toEqual(['abcde', 'fg']);
    expect(printer(5).print('abcde', 10, 'f')).toEqual(['abcde', 'f']);
    expect(printer(5).print('abcde', 13, 'f')).toEqual(['fbcde']);
  });

  it('prints a waiting character when it opens, ignores 0 and stops when closed', () => {
    const ports = new Ports();
    ports.output(130, 65, false);
    const p = new Printer(ports, () => 33, () => {});
    expect(ports.read8(130)).toBe(0);
    ports.output(130, 0, false);
    ports.output(130, 0x4342, true); // a word: only the byte in port 130 is printed
    expect(p.lines).toEqual(['AB']);
    p.close();
    ports.output(130, 68, false);
    expect(ports.read8(130)).toBe(68);
    expect(p.lines).toEqual(['AB']);
  });

  it('keeps a limited number of lines', () => {
    const { print, p } = printer();
    for (let i = 0; i < 2500; i++) print('n', 10);
    expect(p.lines.length).toBe(2000);
  });
});

it('VGA_STATE switches port 3DAh every second, first to 0, until it is closed', () => {
  vi.useFakeTimers();
  try {
    const ports = new Ports();
    ports.output(0x3da, 7, false);
    const vga = new VgaState(ports);
    const seen = [];
    for (const ms of [999, 1, 999, 1, 1000, 1000]) {
      vi.advanceTimersByTime(ms);
      seen.push(ports.read8(0x3da));
    }
    expect(seen).toEqual([7, 0, 0, 255, 0, 255]);
    vga.close();
    vi.advanceTimersByTime(5000);
    expect(ports.read8(0x3da)).toBe(255);
  } finally {
    vi.useRealTimers();
  }
});

describe('thermometer', () => {
  /** Runs `act` with a thermometer and a clock that only `wait` moves. */
  function withThermometer(act: (t: { ports: Ports; device: Thermometer; wait: (ms: number) => number; changes: () => number }) => void) {
    vi.useFakeTimers();
    try {
      const ports = new Ports();
      ports.output(125, 77, false);
      let changes = 0;
      const device = new Thermometer(ports, () => { changes++; });
      expect(ports.read8(125)).toBe(0);
      const wait = (ms: number) => {
        vi.advanceTimersByTime(ms);
        return (ports.read8(125) << 24) >> 24;
      };
      act({ ports, device, wait, changes: () => changes });
      device.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  }

  it('warms up five times as fast as it cools down to the air temperature', () => withThermometer(({ ports, wait, changes }) => {
    ports.output(127, 0xff, false); // only bit 0 counts
    expect(wait(2000)).toBe(10);
    ports.output(127, 0xfe, false);
    // measured in EMU8086: the step that was due comes 200 ms after the last one, the others after a second
    expect(wait(199)).toBe(10);
    expect(wait(1)).toBe(9);
    expect(wait(999)).toBe(9);
    expect(wait(1)).toBe(8);
    expect(wait(20_000)).toBe(0);
    expect(changes()).toBe(20);
    // and the heater warms from the next step on
    ports.output(127, 1, false);
    expect(wait(1000)).toBe(1);
    expect(wait(200)).toBe(2);
  }));

  it('stays between -65 and 120 degrees', () => withThermometer(({ device, ports, wait }) => {
    device.air = '-99';
    expect(wait(10_000)).toBe(-10);
    expect(ports.read8(125)).toBe(0xf6);
    expect(wait(60_000)).toBe(-65);
    device.toggleHeater();
    expect(ports.read8(127)).toBe(1);
    expect(wait(60_000)).toBe(120);
    device.toggleHeater();
    expect(ports.read8(127)).toBe(0);
    device.air = 'warm'; // no number is 0
    expect(wait(200_000)).toBe(0);
  }));
});

describe('stepper motor', () => {
  /** Random commands sent to EMU8086's motor, each with the position it was in afterwards. */
  const MEASURED = `
    2:0 2:0 2:0 5:0 3:31 7:0 1:2 7:2 4:2 0:2 7:2 2:2 0:2 0:2 3:3 1:2 7:2 0:2 6:1 2:0 3:31 0:31
    6:1 6:1 1:2 5:2 1:2 6:1 7:0 0:0 0:0 6:1 2:0 0:0 3:31 7:0 1:2 6:1 1:2 6:1 2:0 0:0 7:0 6:1
    4:2 1:2 0:2 4:2 5:2 7:2 7:2 7:2 2:2 4:2 1:2 2:2 3:3 3:3 3:3 5:2 5:2 2:2 0:2 3:3 0:3 1:2
    0:2 7:2 5:2 4:2 7:2 1:2 7:2 0:2 7:2 3:3 0:3 7:4 1:6 7:6 5:6 5:6 1:6 0:6 0:6 0:6 4:6 6:5
    7:4 0:4 4:2 5:2 2:2 3:3 0:3 7:4 0:4 3:3 6:5 2:4 1:6 0:6 6:5 1:6 7:6 6:5 0:5 1:6 4:6 6:5`;

  function withMotor(act: (m: { ports: Ports; motor: StepperMotor; moves: () => number }) => void) {
    vi.useFakeTimers();
    try {
      const ports = new Ports();
      let moves = 0;
      const motor = new StepperMotor(ports, () => { moves++; });
      act({ ports, motor, moves: () => moves });
      motor.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  }

  it('turns like the one of EMU8086', () => withMotor(({ ports, motor }) => {
    expect(ports.read8(7)).toBe(0x80);
    for (const pair of MEASURED.trim().split(/\s+/)) {
      const [command, position] = pair.split(':').map(Number);
      ports.output(7, command, false);
      vi.advanceTimersByTime(110);
      expect(`${command}:${motor.position}`).toBe(`${command}:${position}`);
      expect(ports.read8(7)).toBe(command | 0x80);
    }
  }));

  it('needs time for a step and misses commands that come too early', () => withMotor(({ ports, motor, moves }) => {
    ports.output(7, 6, false);
    vi.advanceTimersByTime(109);
    expect([ports.read8(7), motor.position]).toEqual([6, 0]);
    ports.output(7, 3, false);
    vi.advanceTimersByTime(1);
    expect([ports.read8(7), motor.position, motor.steps, moves()]).toEqual([0x83, 31, -1, 1]);
    vi.advanceTimersByTime(1000); // the same value is not a new command
    expect([motor.position, moves()]).toEqual([31, 1]);
  }));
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
