/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { memo } from 'react';
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';
import { STEPPER_PORT, STEPPER_READY, STEPS_PER_TURN } from '../../../devices/virtual/stepper';

const CENTER = { x: 114.5, y: 54.5 };
/** Left and top of the magnets of bits 0, 1 and 2. */
const MAGNETS: [number, number][] = [[133, 104], [108, 111], [83, 104]];

/** The rotor in position 0, with a tooth above the middle magnet and the mark pointing down. */
const Rotor = memo(() => (
  <>
    {Array.from({ length: 8 }, (_, i) => (
      <path key={i} d="M-8 30v12.5h16V30" transform={`rotate(${i * 45})`} fill="#e8e8e8" stroke="#404040" />
    ))}
    <circle r="32" fill="#f4f4f4" stroke="#000" strokeWidth="1.5" />
    <path d="M0 0v41" stroke="#0f0" strokeWidth="2.5" />
    <circle r="3" fill="#404040" />
  </>
));

/** EMU8086 4.08's Stepper_motor.exe: three magnets in bits 0-2 of port 7 turn the rotor. */
export function StepperMotorWindow() {
  const s = useStore();
  const { stepper } = s.devices;
  if (!stepper) return null;
  const { position, steps } = stepper;
  const byte = s.session.machine.ports.read8(STEPPER_PORT);
  const ready = (byte & STEPPER_READY) !== 0;
  return (
    <Window id="stepper" title="stepper-motor on port 7" icon={<Icons.appStepper />} resizable={false}>
      <div className="device-stepper">
        <svg width={231} height={190} viewBox="0 0 231 190">
          <g transform={`translate(${CENTER.x} ${CENTER.y}) rotate(${(position * 360) / STEPS_PER_TURN})`} data-testid="rotor" data-position={position}><Rotor /></g>
          <text x="75" y="23">{steps > 0 ? '->' : steps < 0 ? '<-' : '-'}</text>
          {MAGNETS.map(([x, y], bit) => (
            <g key={bit}>
              <rect x={x} y={y} width="11" height="11" fill={byte & (1 << bit) ? '#f00' : '#00f'} data-magnet={bit} />
              <text x={x + 1} y={y + 24}>{bit}</text>
            </g>
          ))}
          <text className="state" x="30" y="111" textAnchor="middle" fill={ready ? '#f00' : '#00f'}>{ready ? 'ready' : 'busy'}</text>
          <text x="25" y="127">7</text>
          <text x="84" y="160" fill="#646464">76543210</text>
          <text x="84" y="175" data-testid="stepper-bits">
            {Array.from(byte.toString(2).padStart(8, '0'), (b, i) => <tspan key={i} fill={b === '1' ? '#f00' : '#00f'}>{b}</tspan>)}
          </text>
        </svg>
      </div>
    </Window>
  );
}
