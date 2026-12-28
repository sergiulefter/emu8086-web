/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import type { Ports } from '../ports';

export const STEPPER_PORT = 7;
/** Set by the motor when it is ready for the next command. */
export const STEPPER_READY = 0x80;
/** Time for a step, as measured in EMU8086 4.08. */
export const STEPPER_MS = 110;
/** Steps in one turn: the rotor has eight teeth, and four steps bring the next tooth to the same place. */
export const STEPS_PER_TURN = 32;

/**
 * What the magnets (bits 0-2 of the port) do: the place among the four between two teeth to which they pull the
 * rotor, and which way it goes when it is just as far both ways (0: it stays).
 */
const PULL: readonly ({ to: number; halfway: number } | null)[] = [
  null,
  { to: 2, halfway: 2 },
  { to: 0, halfway: 0 },
  { to: 3, halfway: -2 },
  { to: 2, halfway: -2 },
  { to: 2, halfway: 0 },
  { to: 1, halfway: 2 },
  { to: 0, halfway: 0 },
];

/** Steps the rotor makes from `position` with these magnets on; positive is clockwise. */
export function rotorSteps(position: number, magnets: number): number {
  const pull = PULL[magnets & 7];
  if (!pull) return 0;
  const distance = (pull.to - position) & 3;
  if (distance === 2) return pull.halfway;
  return distance === 3 ? -1 : distance;
}

/**
 * EMU8086 4.08's Stepper_motor.exe. The program writes the magnets to turn on to port 7 with bit 7 clear; the motor
 * moves and then sets bit 7. A command that comes before the last one is done replaces it.
 */
export class StepperMotor {
  /** 0 to 31, clockwise. */
  position = 0;
  /** Steps made by the last command. */
  steps = 0;
  private done = STEPPER_READY;
  private readonly timer: ReturnType<typeof setInterval>;

  /** @param moved called after each command */
  constructor(private readonly ports: Ports, private readonly moved: () => void) {
    ports.set(STEPPER_PORT, STEPPER_READY, false);
    this.timer = setInterval(() => this.look(), STEPPER_MS);
  }

  close(): void {
    clearInterval(this.timer);
  }

  private look(): void {
    const command = this.ports.read8(STEPPER_PORT);
    if (command === this.done) return;
    this.steps = rotorSteps(this.position, command);
    this.position = (this.position + this.steps) & (STEPS_PER_TURN - 1);
    this.done = command | STEPPER_READY;
    this.ports.set(STEPPER_PORT, this.done, false);
    this.moved();
  }
}
