/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { memo, useEffect, useReducer, useState } from 'react';
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';
import { CAR_TICK_MS, CROSSING, ROADS, TRAFFIC_PORT, TrafficCars, lights, type Road } from '../../../devices/virtual/traffic';

/** Centres of the red, yellow and green lamp of each road. */
const LAMPS: Record<Road, [number, number][]> = {
  bottom: [[145, 134], [145, 146], [145, 158]],
  right: [[159, 58], [170, 58], [182, 58]],
  top: [[78, 43], [78, 32], [78, 20]],
  left: [[64, 120], [52, 120], [40, 120]],
};
const LAMP_COLORS = ['#f00', '#ff0', '#0f0'];
const LAMP_NAMES = ['red', 'yellow', 'green'];

/** Bit numbers beside the lamps: character, left edge and baseline. */
const BITS: [string, number, number][] = [
  ['8', 59, 23], ['7', 59, 36], ['6', 59, 47], ['3', 156, 48], ['4', 167, 48], ['5', 179, 48],
  ['0', 157, 138], ['1', 157, 151], ['2', 157, 163], ['B', 35, 139], ['A', 47, 139], ['9', 60, 139],
];

/** The crossing without lamps and cars; the box around it stands for the cable to port 4. */
const Crossing = memo(() => (
  <>
    <rect width={CROSSING.width} height={CROSSING.height} fill="#000" />
    <path d="M12 5h195v166H12z" fill="#f8f8f8" />
    <path d="M12 5h58v45H12zM153 5h54v45h-54zM12 128h58v43H12zM153 128h54v43h-54z" fill="#008000" />
    <path d="M70 5h1v46H12v-1h58zM152 5h1v45h54v1h-55zM12 127h59v44h-1v-43H12zM152 127h55v1h-54v43h-1z" fill="#808080" />
    {/* lane marks and stop lines */}
    <path d="M110.5 7v43M109.5 128v43M12 90.5h57M153 90.5h54" fill="none" stroke="#202020" strokeDasharray="9 3" />
    <path d="M86 50h22v1H86zM114 127h22v1h-22zM152 67h1v22h-1zM70 92h1v22h-1z" fill="#a0a0a0" />
    {/* directions */}
    <g fill="none" stroke="#808080">
      <path d="M94.5 30.5h5v9h4l-6.5 7-6.5-7h4z" />
      <path d="M122.5 148.5h5v-9h4l-6.5-7-6.5 7h4z" />
      <path d="M172.5 75.5v5h-9v4l-7-6.5 7-6.5v4z" />
      <path d="M50.5 100.5v5h9v4l7-6.5-7-6.5v4z" />
    </g>
    <path d="M73 14h11v37H73zM140 128h11v37h-11zM153 53h36v11h-36zM34 115h37v11H34z" fill="#000" />
    {/* wires */}
    <path d="M56 18.5H5M56 30.5H5M56 42.5H5M158.5 36V19.5H213M170.5 36V24.5H213M181.5 36V31.5H213M39.5 140v37M50.5 140v37M64.5 140v37M169 132.5h16.5V177M171 146.5h9.5V177M168 158.5h7.5V177" fill="none" stroke="#fff" />
    <path d="M56 18H4v160h210V19h-55v1h53v156H6V19h50zM107 178h6v16h-6z" fill="#fff" />
    {BITS.map(([c, x, y]) => <text key={c} x={x} y={y}>{c}</text>)}
  </>
));

/** A car seen from above, driving up; 22x33 pixels. */
const Car = () => (
  <>
    <path d="M3 0h16l3 3v27l-3 3H3l-3-3V3z" fill="#000" />
    <path d="M4 1h14l3 3v25l-3 3H4l-3-3V4z" fill="#fff" />
    <path d="M2 2h5v3H2zM15 2h5v3h-5z" fill="#000" />
    <path d="M3 2h3v2H3zM16 2h3v2h-3z" fill="#ff0" />
    <path d="M3 30h5v2H3zM14 30h5v2h-5z" fill="#f00" />
    <path d="M4 9h14v1H4zM3 10h16v1H3zM4 11h14v1H4zM5 12h12v1H5zM5 24h12v1H5zM4 25h14v2H4z" fill="#5a7fa8" />
    <path d="M6 13h10v11H6z" fill="none" stroke="#000" transform="translate(.5 .5) scale(.9 .95)" />
    <path d="M3 13h1v10H3zM18 13h1v10h-1z" fill="#5a7fa8" />
  </>
);

/** Where to put the picture of a car (drawn driving up) on its road. */
const PLACE: Record<Road, (at: number) => string> = {
  bottom: (at) => `translate(114 ${at})`,
  right: (at) => `matrix(0 1 1 0 ${at} 66)`,
  top: (at) => `matrix(1 0 0 -1 86 ${at + 33})`,
  left: (at) => `matrix(0 1 -1 0 ${at + 33} 92)`,
};

function Traffic() {
  const { ports } = useStore().session.machine;
  const [cars] = useState(() => new TrafficCars());
  const [, moved] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(() => {
      cars.tick(ports);
      moved();
    }, CAR_TICK_MS);
    return () => clearInterval(timer);
  }, [cars, ports]);

  const bits = ports.read16(TRAFFIC_PORT).toString(2).padStart(16, '0');
  return (
    <div className="device-traffic">
      <svg width={CROSSING.width} height={CROSSING.height} viewBox={`0 0 ${CROSSING.width} ${CROSSING.height}`} shapeRendering="crispEdges">
        <Crossing />
        {ROADS.map((road) => {
          const on = Object.values(lights(ports, road));
          return LAMPS[road].map(([x, y], i) => (
            <circle key={road + i} cx={x + 0.5} cy={y + 0.5} r={4.5} fill={on[i] ? LAMP_COLORS[i] : '#7f7f7f'} />
          ));
        })}
        {ROADS.map((road) => <g key={road} data-car={road} data-at={cars.at[road]} transform={PLACE[road](cars.at[road])}><Car /></g>)}
      </svg>
      <div className="bits" role="img" aria-label={trafficLabel(ROADS.map((road) => [road, Object.values(lights(ports, road))]))} data-testid="traffic-bits">
        <div>FEDCBA9876543210</div>
        <div>{Array.from(bits, (b, i) => <span key={i} className={i < 4 ? 'unused' : b === '1' ? 'on' : 'off'}>{b}</span>)}</div>
      </div>
      <div className="caption">port 4 (word - 16 bits)</div>
    </div>
  );
}

/** "bottom: red; right: off; …" */
function trafficLabel(roads: [Road, boolean[]][]): string {
  return roads.map(([road, on]) => `${road}: ${LAMP_NAMES.filter((_, i) => on[i]).join(' ') || 'off'}`).join('; ');
}

/** EMU8086 4.08's Traffic_Lights.exe: a crossing with four traffic lights in port 4, and cars that obey them. */
export function TrafficLightsWindow() {
  const s = useStore();
  if (!s.wins.traffic.open) return null;
  return (
    <Window id="traffic" title="Traffic Lights" icon={<Icons.appTraffic />} resizable={false}>
      <Traffic />
    </Window>
  );
}
