/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
import { useState } from 'react';
import { Window } from '../Window';
import { Icons } from '../../icons';
import { useStore } from '../../store';
import { SIMPLE_BYTE_PORT, SIMPLE_WORD_PORT, looksTooLarge, typedNumber } from '../../../devices/virtual/simple';

/** A box whose number goes to the port with every change, and again with Enter. */
function WriteBox({ port, word }: { port: number; word: boolean }) {
  const s = useStore();
  const [text, setText] = useState('');
  const write = (typed: string) => {
    const n = typedNumber(typed);
    if (n === null) s.showMessage({ title: 'simple io test', icon: 'stop', text: `Overflow: ${typed}` });
    setText(n === null ? '' : typed);
    s.session.machine.ports.set(port, n ?? 0, word);
    s.emit();
  };
  return (
    <input
      className={`sunken write${looksTooLarge(text, word ? 0xffff : 0xff) ? ' large' : ''}`}
      aria-label={`write ${word ? 'word' : 'byte'} to port ${port}`}
      autoComplete="off"
      spellCheck={false}
      value={text}
      onChange={(e) => write(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') write(text); }}
    />
  );
}

function ReadBox({ port, word }: { port: number; word: boolean }) {
  const { ports } = useStore().session.machine;
  const value = word ? ports.read16(port) : ports.read8(port);
  return (
    <input className="sunken read" aria-label={`read ${word ? 'word' : 'byte'} from port ${port}`} disabled value={`${value.toString(16).toUpperCase()}h`} />
  );
}

/** EMU8086 4.08's Simple.exe: writes numbers to ports 110 and 112 and shows what is in them. */
export function SimpleIoWindow() {
  const s = useStore();
  if (!s.wins.simple.open) return null;
  return (
    <Window id="simple" title="simple io test" icon={<Icons.appSimple />} resizable={false}>
      <div className="device-simple">
        <i>for hexadecimal digits add h suffix</i>
        <b style={{ top: 27 }}>write byte to port 110:</b>
        <b style={{ top: 59 }}>write word to port 112:</b>
        <span>input ports are updated immediately</span>
        <b style={{ top: 115 }}>read byte from port 110:</b>
        <b style={{ top: 143 }}>read word from port 112:</b>
        <WriteBox port={SIMPLE_BYTE_PORT} word={false} />
        <WriteBox port={SIMPLE_WORD_PORT} word />
        <ReadBox port={SIMPLE_BYTE_PORT} word={false} />
        <ReadBox port={SIMPLE_WORD_PORT} word />
      </div>
    </Window>
  );
}
