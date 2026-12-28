/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';
import { ledText } from '../../../devices/virtual/led';

/** Seven segments on a 12x17 grid: top, top right, bottom right, bottom, bottom left, top left, middle. */
const SEGMENTS = [
  'M2 0h8v1H2zM3 1h6v1H3zM4 2h4v1H4z',
  'M11 1h1v7h-1zM10 2h1v5h-1zM9 3h1v3H9z',
  'M11 9h1v7h-1zM10 10h1v5h-1zM9 11h1v3H9z',
  'M4 14h4v1H4zM3 15h6v1H3zM2 16h8v1H2z',
  'M0 9h1v7H0zM1 10h1v5H1zM2 11h1v3H2z',
  'M0 1h1v7H0zM1 2h1v5H1zM2 3h1v3H2z',
  'M3 7h6v1H3zM2 8h8v1H2zM3 9h6v1H3z',
];
/** Lit segments of 0-9, bit 0 = top. */
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];

function Digit({ value }: { value: number }) {
  return (
    <svg width={12} height={17} viewBox="0 0 12 17" shapeRendering="crispEdges">
      {SEGMENTS.map((d, i) => (DIGITS[value] & (1 << i) ? <path key={i} d={d} fill="#0f0" /> : null))}
    </svg>
  );
}

/** EMU8086 4.08's LED_Display.exe: shows the signed word in port 199. */
export function LedDisplayWindow() {
  const s = useStore();
  if (!s.wins.led.open) return null;
  const text = ledText(s.session.machine.ports);
  return (
    <Window id="led" title="LED display" icon={<Icons.appLed />} resizable={false}>
      <div className="device-led">
        <div className="digits" role="img" aria-label={text.trim()} data-testid="led-value">
          <i className={text[0] === '-' ? 'minus on' : 'minus'} />
          {Array.from(text.slice(1), (c, i) => <Digit key={i} value={Number(c)} />)}
        </div>
        <div className="caption">port 199 (2 bytes)</div>
      </div>
    </Window>
  );
}
