import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Eye, EyeOff, Maximize, Minimize } from 'lucide-react';

export function MapWindow({ render }: { render: (controls: ReactNode) => ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [expanded, expand] = useState(false);
  /* Full screen is sky only. The interface appears while the pointer is at the top or bottom edge, or pinned. */
  const [pinned, show] = useState(false);
  const [near, reach] = useState(false);
  const shown = pinned || near;
  const big = full || expanded;
  useEffect(() => {
    if (!big) return;
    show(false);
    reach(false);
    const el = frame.current!;
    const doc = el.ownerDocument;
    const PANELS = '.map-head, .atlas-base, .float-tools';
    const move = (event: PointerEvent) => {
      const edge = event.clientY < 72 || event.clientY > el.clientHeight - 72;
      const over = (event.target as Element).closest(PANELS);
      /* A field being typed in keeps its panel open. */
      const typing = doc.activeElement?.matches('input:not([type=range]), select');
      reach(edge || !!over || !!typing);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', move);
    const key = (event: KeyboardEvent) => {
      const typing = (event.target as Element).closest('input, select, textarea');
      if (event.key.toLowerCase() === 'h' && !typing && !event.metaKey && !event.ctrlKey) show((v) => !v);
    };
    doc.addEventListener('keydown', key);
    return () => {
      doc.removeEventListener('keydown', key);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', move);
    };
  }, [big]);
  useEffect(() => {
    const doc = frame.current!.ownerDocument;
    const sync = () => setFull(doc.fullscreenElement === frame.current);
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') expand(false);
    };
    doc.addEventListener('fullscreenchange', sync);
    doc.addEventListener('keydown', escape);
    return () => {
      doc.removeEventListener('fullscreenchange', sync);
      doc.removeEventListener('keydown', escape);
    };
  }, []);
  async function toggle() {
    const el = frame.current!;
    if (expanded) return expand(false);
    if (full) return el.ownerDocument.exitFullscreen();
    try {
      await el.requestFullscreen();
    } catch {
      expand(true);
    }
  }
  const label = big ? 'Exit full screen' : 'Full screen';
  const peek = pinned ? 'Unpin interface (H)' : 'Keep interface open (H)';
  const tools = (
    <div className="window-tools">
      {big && (
        <button aria-label={peek} title={peek} aria-pressed={pinned} onClick={() => show(!pinned)}>
          {pinned ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
      <button aria-label={label} title={label} onClick={toggle}>
        {big ? <Minimize size={18} /> : <Maximize size={18} />}
      </button>
    </div>
  );
  return (
    <div ref={frame} className={'map-frame' + (expanded ? ' expanded' : '') + (big && !shown ? ' bare' : '')}>
      {render(big ? null : tools)}
      {big && <div className="float-tools">{tools}</div>}
    </div>
  );
}
