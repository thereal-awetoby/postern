import { useEffect, useRef, useState } from 'react';
import { spring, still } from './motion';

interface Props {
  sliding: boolean;
  ready: boolean;
  label: string;
  onOpen: () => void;
  /** 0 to 1 while the door is being slid open */
  onSlide: (p: number, exit: DOMRect) => void;
  onCancel: () => void;
  onSent: () => void;
}

/** The way out: a button, and while sending, a door you slide open. */
export function Exit({ sliding, ready, label, onOpen, onSlide, onCancel, onSent }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const door = useRef<HTMLButtonElement>(null);
  const hold = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const at = useRef(0);
  const stop = useRef(() => {});
  const [held, setHeld] = useState(false);
  const [sent, setSent] = useState(false);

  const set = (p: number) => {
    at.current = p;
    door.current?.style.setProperty('--o', p.toFixed(4));
    if (track.current) onSlide(p, track.current.getBoundingClientRect());
  };

  useEffect(() => {
    if (sliding) return;
    stop.current();
    at.current = 0;
    door.current?.style.setProperty('--o', '0');
    setSent(false);
  }, [sliding]);

  const finish = () => {
    setSent(true);
    const end = () => onSent();
    if (still()) return end();
    stop.current = spring(at.current * 1000, 1000, 1200, (v) => {
      set(Math.min(1, v / 1000));
      if (v === 1000) setTimeout(end, 260);
    }, 60);
  };

  const back = () => {
    stop.current = spring(at.current * 1000, 0, 0, (v) => {
      set(Math.max(0, v / 1000));
      if (v === 0) onCancel();
    });
  };

  return (
    <div className="exit" ref={track} data-sliding={sliding || undefined} data-held={held || undefined}>
      <span className="exit-hint" aria-hidden="true">{ready ? 'Slide to send' : 'Enter an amount'}</span>
      <button
        ref={door}
        className="exit-door"
        aria-label={sliding ? label : undefined}
        disabled={sliding && !ready}
        onClick={() => {
          if (!sliding) onOpen();
        }}
        onKeyDown={(e) => {
          if (sliding && !sent && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            finish();
          }
        }}
        onPointerDown={(e) => {
          if (!sliding || sent || !ready) return;
          stop.current();
          e.currentTarget.setPointerCapture(e.pointerId);
          hold.current = { x: e.clientX, from: at.current, moved: false };
          setHeld(true);
        }}
        onPointerMove={(e) => {
          const h = hold.current;
          if (!h) return;
          const room = track.current!.clientWidth - 84;
          h.moved ||= Math.abs(e.clientX - h.x) > 4;
          set(Math.min(1, Math.max(0, h.from + (e.clientX - h.x) / room)));
        }}
        onPointerUp={() => {
          if (!hold.current) return;
          const { moved } = hold.current;
          hold.current = null;
          setHeld(false);
          if (at.current > 0.86) finish();
          else {
            if (!moved) set(0.1);
            back();
          }
        }}
      >
        <span className="exit-word">{sent ? 'On its way' : 'Send'}</span>
        <svg className="exit-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 12h15M13 6l6 6-6 6" />
        </svg>
      </button>
    </div>
  );
}
