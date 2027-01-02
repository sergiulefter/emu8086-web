/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * SVG icons drawn for emu8086-web in the manner of EMU8086's 16-colour bitmaps: black one-pixel outlines,
 * flat colours and hard edges. They keep its motifs and colours (a green, red or yellow chip for the editor,
 * emulator and source windows), but the drawings are our own, not traced or copied.
 *
 * Toolbar icons use an 18x18 grid and window icons a 16x16 grid, both shown at that size, so one unit is one
 * pixel. Outlines sit on half units to fill whole pixels.
 */
import type { JSX, ReactNode } from 'react';

type P = { size?: number };
const S = ({ size, children, vb }: { size: number; children: ReactNode; vb: string }) => (
  <svg width={size} height={size} viewBox={vb} aria-hidden="true" focusable="false">{children}</svg>
);

/** Toolbar icon. */
const Tool = ({ size = 18, children }: { size?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" shapeRendering="crispEdges" aria-hidden="true" focusable="false">{children}</svg>
);

/** Window and taskbar icon. */
const Win = ({ children }: { children: ReactNode }) => (
  <svg width={16} height={16} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" focusable="false">{children}</svg>
);

/** The 8086 as a chip: four pins on each side and "86" on the die. Fills a 16x16 grid. */
const Chip = ({ fill }: { fill: string }) => (
  <>
    <path d="M3 0h1v16H3zM6 0h1v16H6zM9 0h1v16H9zM12 0h1v16h-1zM0 3h16v1H0zM0 6h16v1H0zM0 9h16v1H0zM0 12h16v1H0z" fill="#000" />
    <rect x="2" y="2" width="12" height="12" fill="#000" />
    <rect x="3" y="3" width="10" height="10" fill={fill} />
    <path d="M4 5h3v6H4zM9 5h3v1H9zM9 6h1v5H9zM10 7h2v1h-2zM11 8h1v3h-1zM10 10h1v1h-1z" fill="#000" />
    <path d="M5 6h1v1H5zM5 8h1v2H5z" fill={fill} />
  </>
);

/** Diagonal bands from the bottom left (first colour) to the top right (last). */
const Bands = ({ colors }: { colors: string[] }) => (
  <>
    <rect width="16" height="16" fill={colors[colors.length - 1]} />
    {colors.slice(0, -1).reverse().map((c, i) => {
      const d = 32 - ((i + 1) * 32) / colors.length; // distance from the corner covered by this and earlier colours
      return <path key={c} d={`M0 16V${16 - d}L${d} 16z`} fill={c} />;
    })}
  </>
);
const GREY = ['#f0f0f0', '#d0d0d0', '#b0b0b0', '#909090', '#707070', '#505050', '#303030', '#101010'];

const LetterF = ({ border }: { border: string }) => (
  <>
    <rect width="16" height="16" fill={border} />
    <rect x="1" y="2" width="14" height="12" fill="#ff0" />
    <path d="M5 4h7v2H7v2h4v2H7v3H5z" fill="#000" />
  </>
);

/** Open folder with an arrow: "open" and "Load". */
const Folder = () => (
  <>
    <path d="M1.5 15.5v-11h4l1 2h6v3" fill="#ffff9c" stroke="#000" />
    <path d="M1.5 15.5l3-6h12l-3 6z" fill="#808000" stroke="#000" />
    <path d="M9 3h1v1H9zM10 2h3v1h-3zM13 3h1v1h-1zM12 4h5v1h-5zM13 5h3v1h-3zM14 6h1v1h-1z" fill="#000" />
  </>
);

export const Icons: Record<string, (p: P) => JSX.Element> = {
  new: () => (
    <Tool>
      <path d="M3.5 1.5h7l4 4v11h-11z" fill="#fff" stroke="#000" />
      <path d="M10.5 1.5v4h4" fill="none" stroke="#000" />
    </Tool>
  ),
  open: () => <Tool><Folder /></Tool>,
  examples: () => (
    <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path d="M9 .8l2.5 5.4 5.9.7-4.4 4 1.2 5.8L9 13.8l-5.2 2.9L5 10.9l-4.4-4 5.9-.7z" fill="#f7c52b" stroke="#8a5a00" strokeLinejoin="round" />
      <path d="M9 2.6v6.6L6.9 6.8zM2.3 7.4l4.4.2L9 9.2zM5 15.1l.9-4L9 9.2z" fill="#fff0a0" />
      <path d="M15.7 7.4L9 9.2l3 1.5zM13 15.1L9 9.2v3.6z" fill="#d18e0c" />
    </svg>
  ),
  save: () => (
    <Tool>
      <path d="M1.5 1.5h15v15h-14l-1-1z" fill="#808000" stroke="#000" />
      <path d="M4 2h10v7H4z" fill="#fff" />
      <path d="M4 9h10v1H4zM3 2h1v7H3zM14 2h1v7h-1zM5 11h8v5H5z" fill="#000" />
      <path d="M10 12h2v4h-2z" fill="#fff" />
    </Tool>
  ),
  compile: () => (
    <Tool>
      <path d="M1.5 9.5h15v7h-15z" fill="#fff" stroke="#000" />
      {[3, 5, 7, 9, 11, 13].map((x) => <path key={x} d={`M${x} 11h1v1h-1zM${x} 14h1v1h-1z`} fill="#000" />)}
      {[1, 7, 13].map((x) => <path key={x} d={`M${x + 1} 1h1v4h-1zM${x - 1} 5h5v1h-5zM${x} 6h3v1h-3zM${x + 1} 7h1v1h-1z`} fill="#000080" />)}
    </Tool>
  ),
  emulate: () => (
    <Tool>
      <path d="M4 2v14l11-7z" fill="#0f0" />
      <path d="M4 2h1v14H4z" fill="#808080" />
      <path d="M4.5 2.5L15 9" fill="none" stroke="#808080" />
      <path d="M4.5 16L15 9.5" fill="none" stroke="#c0c0c0" />
    </Tool>
  ),
  calculator: () => (
    <Tool>
      <path d="M2 4h16v12H2z" fill="#000060" />
      <path d="M0 2h17v13H0z" fill="#008080" />
      <path d="M0 2h17v1H0zM0 2h1v13H0z" fill="#0ff" />
      <path d="M2 4h13v4H2z" fill="#000" />
      <path d="M3 5h12v3H3z" fill="#fff" />
      <path d="M11 6h1v1h-1zM13 6h1v1h-1z" fill="#000" />
      {[3, 5, 7, 9, 11, 13].map((x) => <path key={x} d={`M${x} 10h1v1h-1zM${x} 12h1v1h-1z`} fill="#fff" />)}
    </Tool>
  ),
  convertor: () => (
    <Tool>
      <path d="M4 3h13v15H4z" fill="#808080" />
      <path d="M2.5 1.5h12v15h-12z" fill="#00d8f0" stroke="#0040c0" />
      <path d="M4 3h9v4H4z" fill="#000" />
      <path d="M5 4h1v2H5zM7 4h2v1H7zM7 5h1v1H7zM10 4h2v1h-2zM11 5h1v1h-1z" fill="#0f0" />
      {[4, 7, 10].map((x) => [8, 11, 14].map((y) => (
        <path key={`${x} ${y}`} d={`M${x} ${y}h2v2h-2z`} fill={(x + y) % 2 ? '#0060ff' : '#fff'} />
      )))}
    </Tool>
  ),
  options: () => (
    <Tool>
      <path d="M5 6l3-1 9 9v2l-1 1h-2l-9-9z" fill="#000" />
      <path d="M7 7l8.5 8.5" stroke="#fff" strokeWidth="2" />
      <path d="M1 2h2v2h2V1h2v6H3V6H1z" fill="#000" />
      <path d="M2.5 15.5l9-9" stroke="#000" strokeWidth="4" />
      <path d="M2.5 15.5l9-9" stroke="#a00000" strokeWidth="1.5" />
      <path d="M8.5 2.5l2-1h3l4 5-2 2-2-1-1 1-2.5-3z" fill="#808000" stroke="#000" />
    </Tool>
  ),
  help: () => (
    <Tool>
      <path d="M5 1h8v1h1v1h1v5h-1v1h-1v1h-1v2H7V8h1V7h1V6h1V5H9v2H3V3h1V2h1z" fill="#000" />
      <path d="M5 2h8v1h1v4h-1v1h-1v1h-1v2H8V9h1V8h1V7h1V4H7v2H4V3h1z" fill="#ff0" />
      <path d="M7 13h5v4H7z" fill="#000" />
      <path d="M8 14h3v2H8z" fill="#ff0" />
    </Tool>
  ),
  about: () => <Tool><g transform="translate(1 1)"><Chip fill="#0f0" /></g></Tool>,
  load: () => <Tool><Folder /></Tool>,
  reload: () => (
    <Tool>
      <path d="M2 5h3v8h8V8h-2V5h5v11H2z" fill="#00f" />
      <path d="M6 6.5L11.5 1v11z" fill="#00f" />
    </Tool>
  ),
  stepBack: () => (
    <Tool>
      <path d="M11 1v16L3 9z" fill="#f00" />
      <path d="M9 5v8L5 9z" fill="#ff0" />
      <path d="M13 2h2v14h-2z" fill="#f00" />
    </Tool>
  ),
  singleStep: () => (
    <Tool>
      <path d="M3 2h2v14H3z" fill="#008080" />
      <path d="M7 1v16l8-8z" fill="#008080" />
      <path d="M9 5v8l4-4z" fill="#0f0" />
    </Tool>
  ),
  run: () => (
    <Tool>
      <path d="M8 1h2l8 8-8 8H8l8-8z" fill="#008080" />
      <path d="M2 1v16l8-8z" fill="#008080" />
      <path d="M4 5v8l4-4z" fill="#0f0" />
    </Tool>
  ),

  appEditor: () => <Win><Chip fill="#0f0" /></Win>,
  appEmulator: () => <Win><Chip fill="#f00" /></Win>,
  appSource: () => <Win><Chip fill="#ff0" /></Win>,
  appScreen: () => (
    <Win>
      {['#ff0', '#ffd800', '#ffb000', '#ff8000', '#ff2000', '#ff8000', '#ffb000', '#ffd800'].map((c, i) => (
        <rect key={i} y={i * 2} width="16" height="2" fill={c} />
      ))}
      <path d="M1 4h4v1H1zM1 5h1v3H1zM1 8h4v1H1zM4 9h1v3H4zM1 11h3v1H1zM6 4h4v1H6zM6 5h1v7H6zM7 11h3v1H7zM11 4h4v1h-4zM11 5h1v7h-1zM14 5h1v3h-1zM12 8h2v1h-2zM13 9h1v1h-1zM14 10h1v2h-1z" fill="#000" />
    </Win>
  ),
  appAscii: () => (
    <Win>
      <rect width="16" height="16" fill="#00f" />
      <path d="M6 2h4v2h2v10h-3v-3H7v3H4V4h2zM7 5v3h2V5z" fill="#fff" fillRule="evenodd" />
    </Win>
  ),
  /** Windows without an icon of their own: options, value viewer, dialogs. */
  appTool: () => <Win><Bands colors={GREY} /></Win>,
  appFlags: () => <Win><LetterF border="#0f0" /></Win>,
  appLexFlags: () => <Win><LetterF border="#f0f" /></Win>,
  appStack: () => (
    <Win>
      <Bands colors={['#00ff80', '#00e080', '#00c080', '#00a080', '#008080']} />
      <rect x="4" width="9" height="16" fill="#000" />
      {[1, 4, 7, 10, 13].map((y) => <rect key={y} x="5" y={y} width="7" height="2" fill="#00c080" />)}
    </Win>
  ),
  appVars: () => (
    <Win>
      <rect width="16" height="16" fill="#ff0" />
      <path d="M1.5 1.5h13v13h-13zM1 5.5h14M1 9.5h14M9.5 1v14" fill="none" stroke="#000080" />
    </Win>
  ),
  appCalculator: () => (
    <Win>
      <rect width="16" height="16" fill="#000" />
      {['#f0f', '#ff40c0', '#ff8080', '#ffc040', '#ff0'].map((c, i) => <rect key={c} x={3 + i * 2} y="3" width="2" height="10" fill={c} />)}
    </Win>
  ),
  appConvertor: () => (
    <Win>
      <Bands colors={GREY} />
      <rect y="3" width="16" height="10" fill="#d0d0d0" />
      <path d="M1 4h1v8H1zM2 7h2v1H2zM4 4h1v8H4zM6 4h4v1H6zM6 5h1v7H6zM7 7h2v1H7zM7 11h3v1H7zM11 4h1v2h-1zM14 4h1v2h-1zM12 6h2v3h-2zM11 9h1v3h-1zM14 9h1v3h-1z" fill="#00f" />
    </Win>
  ),
  appMemory: () => (
    <Win>
      <Bands colors={['#fff', '#d0e8d0', '#a0d0a0', '#70b870', '#409840', '#208020', '#208020']} />
      <path d="M3.5 3.5h9v9h-9z" fill="none" stroke="#fff" />
      <path d="M5 1h1v2H5zM8 1h1v2H8zM11 1h1v2h-1zM1 5h2v1H1zM1 8h2v1H1zM1 11h2v1H1zM13 5h2v1h-2zM13 8h2v1h-2z" fill="#fff" />
      <path d="M5 13h1v2H5zM8 13h1v2H8zM11 13h1v2h-1zM13 11h2v1h-2z" fill="#208020" />
    </Win>
  ),
  appDebug: () => <Win><Bands colors={['#f00', '#d80000', '#b00000', '#880000', '#600000', '#380000', '#100000']} /></Win>,
  appLed: () => (
    <Win>
      <rect y="2" width="16" height="12" fill="#000" />
      {['#0f0', '#00d828', '#00b050', '#008878', '#0060a0', '#0038c8', '#00f'].map((c, i) => <rect key={c} x={1 + i * 2} y="3" width="2" height="10" fill={c} />)}
    </Win>
  ),
  appTraffic: () => (
    <Win>
      <rect x="4" width="8" height="16" fill="#000" />
      <path d="M7 1h2v1h1v2H9v1H7V4H6V2h1z" fill="#f00" />
      <path d="M7 6h2v1h1v2H9v1H7V9H6V7h1z" fill="#ff0" />
      <path d="M7 11h2v1h1v2H9v1H7v-1H6v-2h1z" fill="#0f0" />
    </Win>
  ),
  appSimple: () => <Win><Bands colors={['#00f', '#2000e0', '#4000c0', '#6000a0', '#800080', '#a00060', '#c00040', '#f00']} /></Win>,
  appPrinter: () => (
    <Win>
      <path d="M4 0h8v6H4zM1 5h14v7H1z" fill="#000" />
      <path d="M5 1h6v5H5z" fill="#fff" />
      <path d="M6 2h4v1H6zM6 4h3v1H6z" fill="#00f" />
      <path d="M2 6h12v5H2z" fill="#ff0" />
      <path d="M11 7h2v1h-2z" fill="#f00" />
      <path d="M3 9h10v7H3z" fill="#000" />
      <path d="M4 10h8v5H4z" fill="#fff" />
      <path d="M5 11h6v1H5zM5 13h4v1H5z" fill="#00f" />
    </Win>
  ),
  appVga: () => (
    <Win>
      <path d="M1 1h14v11H1zM6 12h4v2H6zM3 14h10v1H3z" fill="#000" />
      <path d="M2 2h12v9H2z" fill="#c0c0c0" />
      <path d="M3 3h10v7H3z" fill="#00f" />
      <path d="M4 5h8v1H4zM4 7h5v1H4z" fill="#fff" />
    </Win>
  ),
  appThermometer: () => (
    <Win>
      <path d="M6 0h4v1h1v8h1v1h1v4h-1v1h-1v1H5v-1H4v-1H3v-4h1V9h1V1h1z" fill="#000" />
      <path d="M6 1h4v9h1v1h1v2h-1v1h-1v1H6v-1H5v-1H4v-2h1v-1h1z" fill="#fff" />
      <path d="M7 5h2v6h1v2H9v1H7v-1H6v-2h1z" fill="#f00" />
    </Win>
  ),
  appStepper: () => (
    <Win>
      <path d="M6 0h4v3h3v3h3v4h-3v3h-3v3H6v-3H3v-3H0V6h3V3h3z" fill="#000" />
      <path d="M7 1h2v3h3v3h3v2h-3v3H9v3H7v-3H4V9H1V7h3V4h3z" fill="#c0c0c0" />
      <path d="M7 7h2v2H7zM9 5h2v2H9z" fill="#00a000" />
    </Win>
  ),
  appRobot: () => (
    <Win>
      <path d="M0 0h16v16H0z" fill="#ff0" />
      <path d="M2 2h12v12H2z" fill="#00f" />
      <path d="M4 7h5V4h1v1h1v1h1v1h1v2h-1v1h-1v1h-1v1H9V9H4z" fill="#fff" />
    </Win>
  ),
  appCondition: () => (
    <S size={16} vb="0 0 16 16">
      <circle cx="8" cy="8" r="7.5" fill="#f00" />
      <path d="M3 6h10v4H3z" fill="#fff" />
    </S>
  ),
  msgStop: () => (
    <S size={16} vb="0 0 16 16">
      <circle cx="8" cy="8" r="6.5" fill="#c62828" stroke="#6d0f0f" />
    </S>
  ),
  bigInfo: () => (
    <S size={32} vb="0 0 32 32">
      <circle cx="16" cy="16" r="14" fill="#2a64c8" stroke="#123a80" />
      <rect x="14.4" y="13.5" width="3.2" height="10" fill="#fff" />
      <circle cx="16" cy="9.6" r="2" fill="#fff" />
    </S>
  ),
  bigError: () => (
    <S size={32} vb="0 0 32 32">
      <circle cx="16" cy="16" r="14" fill="#d32f2f" stroke="#7a1010" />
      <path d="M10.5 10.5l11 11M21.5 10.5l-11 11" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
    </S>
  ),
  bigWarn: () => (
    <S size={32} vb="0 0 32 32">
      <path d="M16 3l14 25H2z" fill="#f2c12e" stroke="#7a5d00" strokeLinejoin="round" />
      <rect x="14.5" y="11" width="3" height="9" fill="#222" />
      <circle cx="16" cy="23.5" r="1.8" fill="#222" />
    </S>
  ),
  dropArrow: () => (
    <S size={8} vb="0 0 8 8">
      <path d="M1 2.5h6L4 6z" fill="#000" />
    </S>
  ),
};
