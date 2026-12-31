import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';
import { Printer } from '../../src/devices/virtual/printer';
import { STATUS_PORT } from '../../src/devices/virtual/robot';
import { STEPPER_PORT, STEPPER_READY } from '../../src/devices/virtual/stepper';
import { VGA_STATE_PORT } from '../../src/devices/virtual/vgaState';
import { EXAMPLES, TEMPLATES } from '../../src/examples';

describe('bundled examples assemble and run to a normal exit, or without an end', () => {
  for (const ex of EXAMPLES) {
    it(ex.name, () => {
      const r = assemble(ex.source);
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const m = new Machine();
      m.load(r, ex.fileName);
      if (r.devices.includes('printer.exe')) new Printer(m.ports, () => 33, () => {}); // the example waits for it
      const keys = [...(ex.input ?? '')];
      let stop = null;
      const motor = r.devices.includes('stepper_motor.exe');
      const robot = r.devices.includes('robot.exe');
      const retrace = r.devices.includes('vga_state.exe');
      for (let i = 0; i < 200_000 && !stop; i++) {
        if (motor) m.ports.set(STEPPER_PORT, m.ports.read8(STEPPER_PORT) | STEPPER_READY, false);
        if (robot) m.ports.set(STATUS_PORT, 0, false);
        if (retrace) m.ports.set(VGA_STATE_PORT, i % 2000 < 1000 ? 0 : 255, false);
        const o = m.step();
        stop = o.stop;
        // a program that polls the keyboard never waits, so it gets its next key after a while
        if (o.waiting || (keys.length > 0 && i % 100_000 === 99_999)) {
          const k = keys.shift();
          if (k === undefined) throw new Error('example waits for more input than provided');
          m.env.pushKey(k.charCodeAt(0), 0);
        }
      }
      expect(stop?.reason).toBe(ex.endless ? undefined : 'exit');
      if (ex.expectScreen !== undefined) expect(m.env.screen.text()).toBe(ex.expectScreen);
    });
  }

  it('templates assemble', () => {
    expect(assemble(TEMPLATES.com).ok).toBe(true);
    expect(assemble(TEMPLATES.exe).outputType).toBe('exe');
    const bin = assemble(TEMPLATES.bin);
    expect(bin.ok).toBe(true);
    const m = new Machine();
    m.load(bin, 'bin.asm');
    expect(m.cpu.sregs[1]).toBe(0x500);
    expect(m.step().stop?.reason).toBe('halt');
    const boot = assemble(TEMPLATES.boot);
    expect(boot.ok).toBe(true);
    m.load(boot, 'boot.asm');
    expect(m.cpu.ip).toBe(0x7c00);
    expect(m.mem.read8(0x7c00)).toBe(0xf4);
  });
});
