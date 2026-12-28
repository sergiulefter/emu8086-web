/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * EMU8086 4.08's virtual devices. There each one is a separate Windows program that polls the ports; here a
 * device is a window, and only its behaviour is reproduced (the code and pictures are our own).
 */

/** Devices that exist here; also the id of the device's window. */
export type DeviceId = 'led' | 'traffic' | 'simple' | 'printer' | 'vga' | 'thermometer' | 'stepper';

export interface DeviceInfo {
  /** Program name in the "virtual devices" menu and in `#start=…#`. */
  program: string;
  /** null while the device is not available here. */
  id: DeviceId | null;
  /** Ports the device reads or writes. */
  ports: readonly number[];
}

export const VIRTUAL_DEVICES: readonly DeviceInfo[] = [
  { program: 'LED_Display.exe', id: 'led', ports: [199, 200] },
  { program: 'Printer.exe', id: 'printer', ports: [130] },
  { program: 'Robot.exe', id: null, ports: [9, 10, 11] },
  { program: 'Simple.exe', id: 'simple', ports: [110, 112, 113] },
  { program: 'Stepper_motor.exe', id: 'stepper', ports: [7] },
  { program: 'Thermometer.exe', id: 'thermometer', ports: [125, 127] },
  { program: 'Traffic_Lights.exe', id: 'traffic', ports: [4, 5] },
  { program: 'VGA_STATE.exe', id: 'vga', ports: [0x3da] },
];

/** Finds an available device by program name. As in EMU8086 the case does not matter, but `.exe` is required. */
export function deviceByProgram(program: string): DeviceId | null {
  const name = program.toLowerCase();
  return VIRTUAL_DEVICES.find((d) => d.program.toLowerCase() === name)?.id ?? null;
}

/** Ports of a device window; none for other windows. */
export function devicePorts(id: string): readonly number[] {
  return VIRTUAL_DEVICES.find((d) => d.id === id)?.ports ?? [];
}
