import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { spring, still } from './scene';

interface Props {
  sliding: boolean;
  ready: boolean;
  /** what the slide says */
  word: string;
  onReceive: () => void;
  onSend: () => void;
  /** 0 to 1 while the amount is being slid out */
  onSlide: (p: number, exit: DOMRect) => void;
  onCancel: () => void;
  onSent: () => void;
}

const KNOB = 72;

/** Receive and Send. While sending, the Send button becomes the thing you slide. */
export function Dock({ sliding, ready, word, onReceive, onSend, onSlide, onCancel, onSent }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLButtonElement>(null);
  const hold = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const at = useRef(0);
  const stop = useRef(() => {});
  const [held, setHeld] = useState(false);
  const [sent, setSent] = useState(false);

  const set = (p: number) => {
    at.current = p;
    track.current?.style.setProperty('--slid', p.toFixed(4));
    if (track.current) onSlide(p, track.current.getBoundingClientRect());
  };

  useEffect(() => {
    if (sliding) return;
    stop.current();
    at.current = 0;
    track.current?.style.setProperty('--slid', '0');
    setSent(false);
  }, [sliding]);

  const finish = () => {
    setSent(true);
    navigator.vibrate?.(12);
    if (still()) return onSent();
    stop.current = spring(at.current * 1000, 1000, 1200, (v) => {
      set(Math.min(1, v / 1000));
      if (v === 1000) setTimeout(onSent, 420);
    }, 60);
  };

  const back = () => {
    stop.current = spring(at.current * 1000, 0, 0, (v) => {
      set(Math.max(0, v / 1000));
      if (v === 0) onCancel();
    });
  };

  return (
    <div className="dock" data-sliding={sliding || undefined} data-held={held || undefined} data-sent={sent || undefined}>
      <button className="button glass receive" tabIndex={sliding ? -1 : undefined} aria-hidden={sliding || undefined} onClick={onReceive}>
        <Icon name="receive" />
        Receive
      </button>
      <div className="track" ref={track}>
        <span className="track-word" aria-hidden="true">
          {word}
        </span>
        <button
          ref={knob}
          className="button gold knob"
          aria-label={sliding ? word : 'Send'}
          disabled={sliding && !ready}
          onClick={() => {
            if (!sliding) onSend();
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
            const room = track.current!.clientWidth - KNOB;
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
          <span className="knob-word">
            <Icon name="send" />
            Send
          </span>
          <span className="knob-arrow">
            <Icon name="right" />
          </span>
          <span className="knob-sent">
            <Icon name="check" />
            On its way
          </span>
        </button>
      </div>
    </div>
  );
}
