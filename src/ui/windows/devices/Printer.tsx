/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { useLayoutEffect, useRef } from 'react';
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';

/** EMU8086 4.08's Printer.exe: prints the characters written to port 130. */
export function PrinterWindow() {
  const s = useStore();
  const { printer } = s.devices;
  const paper = useRef<HTMLPreElement>(null);
  const version = printer?.version;
  // show the line that was printed last
  useLayoutEffect(() => {
    if (paper.current) paper.current.scrollTop = paper.current.scrollHeight;
  }, [version]);
  if (!printer) return null;
  const newPage = () => {
    printer.newPage();
    s.emit();
  };
  return (
    <Window id="printer" title="printer emulation" icon={<Icons.appPrinter />} maximizable={false} minH={120}>
      <div className="device-printer">
        <button className="btn3d" onClick={newPage}>new page</button>
        <b>printer data port: 130d</b>
        <pre ref={paper} tabIndex={0} aria-label="paper" data-testid="paper">{printer.lines.join('\n')}</pre>
      </div>
    </Window>
  );
}
