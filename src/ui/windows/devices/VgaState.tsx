/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';

/** EMU8086 4.08's VGA_STATE.exe: works in the background while this small window is open. */
export function VgaStateWindow() {
  const s = useStore();
  if (!s.wins.vga.open) return null;
  return (
    <Window id="vga" title="VGA STATE" icon={<Icons.appVga />} tool resizable={false}>
      <div className="device-vga">EMULATION</div>
    </Window>
  );
}
