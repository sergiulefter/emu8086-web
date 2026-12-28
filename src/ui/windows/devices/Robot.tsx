/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { memo, useState, type ReactNode } from 'react';
import { Window } from '../Window';
import { MenuPopup } from '../../Menu';
import { Icons } from '../../icons';
import { useStore } from '../../store';
import { COLUMNS, MOVE_MS, ROWS, type Cell, type Tool } from '../../../devices/virtual/robot';

const SIZE = 32;

/** The robot facing right. */
const RobotPicture = memo(() => (
  <>
    {[6, 14].flatMap((x) => [3, 23].map((y) => <rect key={`${x}-${y}`} x={x + 0.5} y={y + 0.5} width="5" height="4" fill="#ff0" stroke="#000" />))}
    <path d="M23 9.5h3M23 21.5h3M26.5 8v3M27.5 8v3M26.5 20v3M27.5 20v3" stroke="#000" />
    <rect x="4.5" y="6.5" width="18" height="18" fill="#00f" stroke="#000" />
    <path d="M7.5 13.5h7v-4l6 6-6 6v-4h-7z" fill="#fff" stroke="#000" />
  </>
));

const WallPicture = memo(() => (
  <>
    <path d="M.5 24.5l7 7M.5 16.5l15 15M.5 8.5l23 23M.5.5l31 31M8.5.5l23 23M16.5.5l15 15M24.5.5l7 7M7.5.5l-7 7M15.5.5l-15 15M23.5.5l-23 23M31.5.5l-31 31M31.5 8.5l-23 23M31.5 16.5l-15 15M31.5 24.5l-7 7" stroke="#000" />
    <rect x=".5" y=".5" width="31" height="31" fill="none" stroke="#000" />
  </>
));

const LampPicture = memo(({ on }: { on: boolean }) => (
  <>
    <circle cx="16" cy="16" r="12.5" fill={on ? '#ff0' : '#c0c0c0'} stroke="#000" />
    <path d="M7.5 7.5l17 17M24.5 7.5l-17 17" stroke="#000" />
  </>
));

const PICTURES: Record<Cell, ReactNode> = {
  '.': null,
  '#': <WallPicture />,
  o: <LampPicture on={false} />,
  '*': <LampPicture on />,
};

const TOOLS: { tool: Tool; title: string; x: number; picture: ReactNode }[] = [
  { tool: 'robot', title: 'Robot', x: 3, picture: <RobotPicture /> },
  { tool: 'wall', title: 'Wall', x: 38, picture: <WallPicture /> },
  { tool: 'lamp', title: 'Lamp', x: 72, picture: <LampPicture on /> },
];

const CELLS = Array.from({ length: COLUMNS * ROWS }, (_, i) => ({ x: i % COLUMNS, y: Math.floor(i / COLUMNS) }));

function Bits({ y, label, value, port }: { y: number; label: string; value: number; port: number }) {
  return (
    <text y={y}>
      <tspan x="111" fill="#646464">{label}</tspan>
      <tspan x="183" data-testid={`robot-${label.slice(0, -1)}`}>
        {Array.from(value.toString(2).padStart(8, '0'), (b, i) => <tspan key={i} fill={b === '1' ? '#f00' : '#00f'}>{b}</tspan>)}
      </tspan>
      <tspan x={port < 10 ? 271 : 263}>{port}</tspan>
    </text>
  );
}

/** EMU8086 4.08's Robot.exe: a robot that obeys the commands in port 9, on a map that can be edited. */
export function RobotWindow() {
  const s = useStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const { robot } = s.devices;
  if (!robot) return null;
  const angle = robot.facing - robot.turning * 45;
  return (
    <Window id="robot" title="robot on port 9 (3 bytes)" icon={<Icons.appRobot />} resizable={false}>
      <div className="device-robot" onClick={(e) => { if (e.target === e.currentTarget) robot.choose('eraser'); }}>
        <svg
          className="map"
          width={COLUMNS * SIZE + 2}
          height={ROWS * SIZE + 2}
          viewBox={`-1 -1 ${COLUMNS * SIZE + 2} ${ROWS * SIZE + 2}`}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
        >
          {CELLS.map(({ x, y }) => <g key={`${x},${y}`} transform={`translate(${x * SIZE} ${y * SIZE})`}>{PICTURES[robot.cell(x, y)]}</g>)}
          {robot.visible && (
            <g
              data-testid="robot"
              data-at={`${robot.x},${robot.y}`}
              data-angle={angle}
              style={{
                transform: `translate(${robot.x * SIZE}px, ${robot.y * SIZE}px)`,
                transition: robot.moving ? `transform ${MOVE_MS}ms linear` : 'none',
              }}
            >
              <g transform={`rotate(${-angle} 16 16)`}><RobotPicture /></g>
            </g>
          )}
          {CELLS.map(({ x, y }) => (
            <rect
              key={`${x},${y}`}
              className="cell"
              data-cell={`${x},${y}`}
              data-is={robot.cell(x, y)}
              x={x * SIZE}
              y={y * SIZE}
              width={SIZE}
              height={SIZE}
              onPointerDown={(e) => { if (e.button === 0) robot.edit(x, y); }}
            />
          ))}
        </svg>
        <span className="message" data-testid="robot-message">{robot.message}</span>
        {TOOLS.map(({ tool, title, x, picture }) => (
          <button key={title} title={title} aria-label={title} aria-pressed={robot.tool === tool} style={{ left: x }} onClick={() => robot.choose(tool)}>
            <svg width={SIZE} height={SIZE}>{picture}</svg>
          </button>
        ))}
        <svg className="ports" width="298" height="267">
          <text y="214"><tspan x="183" fill="#646464">76543210</tspan><tspan x="255">port</tspan></text>
          <Bits y={229} label="command:" value={robot.command} port={9} />
          <Bits y={244} label="data:" value={robot.data} port={10} />
          <Bits y={259} label="status:" value={robot.status} port={11} />
        </svg>
      </div>
      {menu && (
        <MenuPopup
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Switch Off All Lamps', action: () => robot.switchAllLamps(false) },
            { label: 'Switch On All Lamps', action: () => robot.switchAllLamps(true) },
          ]}
        />
      )}
    </Window>
  );
}
