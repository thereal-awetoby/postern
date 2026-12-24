import { useImperativeHandle, useRef, type Ref } from 'react';
import { HEIGHT, WIDTH, leaf } from './leaf';

export interface DoorHandle {
  /** The clear opening, for whatever passes through it. */
  opening: () => DOMRect;
  swing: (open: number) => void;
}

const shape = (grow: number, up = grow / 2) => {
  const w = WIDTH + grow;
  const h = HEIGHT + up;
  return `M${-w / 2} 0V${-(h - w / 2)}a${w / 2} ${w / 2} 0 0 1 ${w} 0V0`;
};

/** A doorway in the wall. Everything that moves is drawn by `swing`, outside React. */
export function Door({ ref }: { ref: Ref<DoorHandle> }) {
  const opening = useRef<SVGPathElement>(null);
  const root = useRef<SVGSVGElement>(null);
  const last = useRef(-1);

  useImperativeHandle(ref, () => ({
    opening: () => opening.current!.getBoundingClientRect(),
    swing(open) {
      if (Math.abs(open - last.current) < 0.0004) return;
      last.current = open;
      const svg = root.current!;
      const l = leaf(open);
      const set = (name: string, values: Record<string, string | number>) => {
        const part = svg.querySelector(`[data-part=${name}]`)!;
        for (const key in values) part.setAttribute(key, String(values[key]));
      };
      svg.style.setProperty('--lit', String(Math.min(1, Math.max(0, open) * 5)));
      svg.dataset.outer = String(l.outer);
      set('back', { d: l.back });
      set('edge', { d: l.edge });
      set('face', { d: l.face });
      set('panels', { d: l.panels });
      set('knob', { cx: l.knob.x, cy: l.knob.y, rx: l.knob.rx });
      set('night', { x1: l.from, x2: l.to });
      set('warm', { x1: l.from, x2: l.to });
    },
  }));

  return (
    <svg ref={root} className="doorway" viewBox="-130 -170 260 190" aria-hidden="true">
      <defs>
        <linearGradient id="stone" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".45" stopColor="#efece6" />
          <stop offset="1" stopColor="#c3beb3" />
        </linearGradient>
        <linearGradient id="bevel">
          <stop stopColor="#b9b3a6" />
          <stop offset=".5" stopColor="#f6f4ef" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id="jamb">
          <stop stopColor="#b9770e" />
          <stop offset=".5" stopColor="#e59a1c" />
          <stop offset="1" stopColor="#ffd27a" />
        </linearGradient>
        <radialGradient id="inside" gradientUnits="userSpaceOnUse" cx="0" cy="6" r="128" gradientTransform="scale(.74 1)">
          <stop stopColor="#fffdf6" />
          <stop offset=".2" stopColor="#fff1c9" />
          <stop offset=".45" stopColor="#ffd36c" />
          <stop offset=".7" stopColor="#ffb526" />
          <stop offset=".9" stopColor="#f59a0a" />
          <stop offset="1" stopColor="#e98805" />
        </radialGradient>
        <linearGradient id="lacquer" data-part="night" gradientUnits="userSpaceOnUse" x1="-39" y1="0" x2="39" y2="-46">
          <stop stopColor="#34353a" />
          <stop offset=".4" stopColor="#1d1e21" />
          <stop offset="1" stopColor="#101113" />
        </linearGradient>
        <linearGradient id="glowing" data-part="warm" gradientUnits="userSpaceOnUse" x1="-39" y1="0" x2="39" y2="0">
          <stop stopColor="#ffc65a" />
          <stop offset=".3" stopColor="#b87410" />
          <stop offset="1" stopColor="#4a2d08" />
        </linearGradient>
        <linearGradient id="crack" gradientUnits="userSpaceOnUse" x1="-41" y1="-90" x2="41" y2="0">
          <stop stopColor="#b86f12" />
          <stop offset=".55" stopColor="#ffb63a" />
          <stop offset="1" stopColor="#fff0c8" />
        </linearGradient>
        <radialGradient id="brass" cx=".35" cy=".3" r=".8">
          <stop stopColor="#fff6d8" />
          <stop offset=".4" stopColor="#ecb650" />
          <stop offset="1" stopColor="#83530b" />
        </radialGradient>
        <filter id="far" x="-90%" y="-60%" width="280%" height="220%">
          <feGaussianBlur stdDeviation="20" />
        </filter>
        <filter id="mid" x="-60%" y="-40%" width="220%" height="180%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <filter id="near" x="-60%" y="-40%" width="220%" height="180%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <filter id="seam">
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
        <clipPath id="above">
          <path d="M-130-170h260V.5h-260z" />
        </clipPath>
      </defs>
      <g clipPath="url(#above)">
        <path className="spill" d={shape(44)} filter="url(#far)" />
        <path d={shape(24)} fill="#6b5a38" opacity=".34" transform="translate(5 7)" filter="url(#mid)" />
        <path d={shape(24)} fill="#4b3e24" opacity=".3" transform="translate(0 1.5)" filter="url(#near)" />
      </g>
      <path d={shape(24)} fill="url(#stone)" />
      <path d={shape(23)} fill="none" stroke="#fff" strokeOpacity=".9" />
      <path d={shape(10)} fill="url(#bevel)" />
      <g clipPath="url(#above)">
        <path d={shape(6)} fill="#54370f" />
        <path d={shape(2)} fill="none" stroke="#ff9f16" strokeWidth="3.4" filter="url(#seam)" />
        <path d={shape(0.8)} fill="none" stroke="url(#crack)" strokeWidth="1.1" />
      </g>
      <path className="lit" d={shape(6)} fill="url(#jamb)" />
      <path ref={opening} d={shape(-1.4)} fill="#0c0b0a" />
      <path className="lit" d={shape(0)} fill="url(#inside)" />
      <path data-part="back" className="leaf-back" />
      <path data-part="edge" className="leaf-edge" />
      <path data-part="face" className="leaf-face" />
      <path data-part="panels" className="leaf-panels" />
      <ellipse data-part="knob" className="leaf-knob" ry="3.7" />
    </svg>
  );
}
