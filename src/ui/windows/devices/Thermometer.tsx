/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { memo } from 'react';
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';
import { HEATER_PORT, LOWEST, TEMPERATURE_PORT, heaterOn } from '../../../devices/virtual/thermometer';

/** Bottom of the red column, whose lowest part is always visible above the bulb. */
const COLUMN_BOTTOM = 396;
/** Height of the column in pixels; a pixel is 0.587 degrees. */
const columnHeight = (t: number) => Math.min(315, Math.ceil((t - LOWEST) / 0.587 - 0.001));
const SCALE = [120, 100, 80, 60, 40, 20, 0, -20, -40];

const Picture = memo(() => (
  <>
    <text x="137" y="13" textAnchor="middle">Thermometer &amp; Heater</text>
    <text x="137" y="29" textAnchor="middle" fill="#000080">Ports 125 - 127</text>
    <text x="54" y="64" textAnchor="middle">°C</text>
    {SCALE.map((t) => (
      <text key={t} x="114" y={COLUMN_BOTTOM - columnHeight(t) + 4} textAnchor="end">{t > 0 ? `+ ${t}` : t < 0 ? `- ${-t}` : t}</text>
    ))}
    {/* thermometer on its board */}
    <rect x="20.5" y="72.5" width="51" height="278" rx="9" fill="none" stroke="#000" />
    <path d="M30.5 85V44.5H256.5V72" fill="none" stroke="#000080" />
    <circle cx="30.5" cy="85" r="4.5" fill="#000080" />
    <path d="M195.5 72.5h124v27h-124zM193.5 382.5h124v27h-124z" fill="#fff" stroke="#000080" />
    <text x="258" y="116" textAnchor="middle" fill="#000080">Data port 125</text>
    <text x="260" y="429" textAnchor="middle">Control port 127</text>
    {/* burner and its cable */}
    <path d="M12.5 416.5h74v12h-74z" fill="#800080" stroke="#000" />
    <path d="M41 486h16v5h5v11c13 3 19 9 19 17v10H17v-10c0-8 6-14 19-17v-11h5z" fill="#000080" stroke="#000" />
    <path d="M69 519.5h72.5V360.5H254.5V382" fill="none" stroke="#f0f" />
    <circle cx="69" cy="519.5" r="5" fill="#ff0" />
  </>
));

const Flame = () => (
  <g className="flame">
    <path d="M49 437c3 8 11 15 11 28 0 11-5 20-11 20s-11-9-11-20c0-6 3-9 5-13 1 3 2 4 3 5 3-6 4-12 3-20z" fill="#f00" />
    <path d="M50 450c1 6 6 10 6 19 0 9-3 15-7 15s-7-6-7-14c0-4 2-6 3-8l2 4c2-5 3-10 3-16z" fill="#ff8000" />
    <path d="M49 464c1 4 3 6 3 11s-1 8-3 8-4-3-4-7 3-7 4-12z" fill="#ff0" />
  </g>
);

const bits = (byte: number) => byte.toString(2).padStart(8, '0');

/** EMU8086 4.08's Thermometer.exe: temperature in port 125, heater in bit 0 of port 127. */
export function ThermometerWindow() {
  const s = useStore();
  const { thermometer } = s.devices;
  if (!thermometer) return null;
  const { ports } = s.session.machine;
  const on = heaterOn(ports);
  const { temperature } = thermometer;
  const height = columnHeight(temperature);
  return (
    <Window id="thermometer" title="thermometer & heater - io device" icon={<Icons.appThermometer />} resizable={false}>
      <div className="device-thermometer">
        <svg width={329} height={533} viewBox="0 0 329 533" shapeRendering="crispEdges">
          <Picture />
          <path d={`M43 ${COLUMN_BOTTOM - height}h7v${height}h-7z`} fill="#f00" />
          <circle cx="46.5" cy="401.7" r="10" fill="#f00" />
          <path d="M42.5 80.5h8v312a10 10 0 1 1-8 0z" fill="none" stroke="#000" />
          {on && <Flame />}
          <text className="degrees" x="162" y="93" textAnchor="middle" data-testid="temperature">{temperature} °</text>
          <text className="bits" x="257" y="90" textAnchor="middle" fill="#00f">{bits(ports.read8(TEMPERATURE_PORT))}</text>
          <text className="bits" x="255" y="400" textAnchor="middle" fill={on ? '#f00' : '#00f'} data-testid="heater">{bits(ports.read8(HEATER_PORT))}</text>
        </svg>
        <label>
          air temperature:
          <input
            className="sunken"
            maxLength={4}
            autoComplete="off"
            value={thermometer.air}
            onChange={(e) => { thermometer.air = e.target.value; s.emit(); }}
          />
        </label>
        <button className="btn3d" aria-label={`turn the heater ${on ? 'off' : 'on'}`} onClick={() => { thermometer.toggleHeater(); s.emit(); }}>{on ? 'Off' : 'On'}</button>
      </div>
    </Window>
  );
}
