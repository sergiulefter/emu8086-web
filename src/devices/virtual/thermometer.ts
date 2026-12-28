/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';
import { val } from './basic';

/** The thermometer writes the temperature here, as a signed byte. */
export const TEMPERATURE_PORT = 125;
/** Bit 0 turns the heater on. */
export const HEATER_PORT = 127;
export const LOWEST = -65;
export const HIGHEST = 120;

export function heaterOn(ports: Ports): boolean {
  return (ports.read8(HEATER_PORT) & 1) !== 0;
}

/**
 * EMU8086 4.08's Thermometer.exe. With the heater on the temperature rises one degree every 200 ms, otherwise it
 * goes one degree towards the air temperature every second. The time to the next step is set at each step, so
 * switching the heater does not change it.
 */
export class Thermometer {
  temperature = 0;
  /** The typed air temperature. */
  air = '0';
  private timer: ReturnType<typeof setTimeout>;

  /** @param changed called after the temperature has changed */
  constructor(private readonly ports: Ports, private readonly changed: () => void) {
    this.set(0);
    this.timer = setTimeout(this.step, 200);
  }

  close(): void {
    clearTimeout(this.timer);
  }

  /** The On/Off button writes to the port, as a program does. */
  toggleHeater(): void {
    this.ports.set(HEATER_PORT, heaterOn(this.ports) ? 0 : 1, false);
  }

  private readonly step = (): void => {
    const heating = heaterOn(this.ports);
    this.timer = setTimeout(this.step, heating ? 200 : 1000);
    const before = this.temperature;
    if (heating) {
      this.set(before + 1);
    } else {
      const air = val(this.air);
      if (this.temperature > air) this.set(this.temperature - 1);
      if (this.temperature < air) this.set(this.temperature + 1);
    }
    if (this.temperature !== before) this.changed();
  };

  private set(temperature: number): void {
    if (temperature < LOWEST || temperature > HIGHEST) return;
    this.temperature = temperature;
    this.ports.set(TEMPERATURE_PORT, temperature, false);
  }
}
