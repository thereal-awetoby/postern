import { forwardRef } from 'react';

const ARCH = 'M0 150V50a50 50 0 0 1 100 0v100z';

/** The arch in the wall. `--open` on the stage swings the leaf from 0 to 1. */
export const Door = forwardRef<SVGSVGElement, { open: boolean; perDay: number; fixed: boolean; onClick: () => void }>(
  function Door({ open, perDay, fixed, onClick }, ref) {
    return (
      <button className="door" onClick={onClick} disabled={fixed}>
        <span className="sign">
          {open ? 'Open' : 'Closed'}
          {open && <span className="wide-only">, ${perDay.toLocaleString('en-US')} a day</span>}
        </span>
        <span className="sr">. The door's rules.</span>
        <svg ref={ref} viewBox="0 0 100 150" aria-hidden="true">
          <path className="lamp" d={ARCH} />
          <path className="jamb" d="M0 150V50A50 50 0 0 1 50 0a50 50 0 0 1 8.700.8A50 50 0 0 0 17.300 50v100z" />
          <g className="leaf">
            <path d={ARCH} />
            <circle cx="16" cy="92" r="4" />
          </g>
        </svg>
      </button>
    );
  },
);

/** The doorway's light where it lands on the floor of the private side: sharp at the sill, soft at the far end. */
export function Light() {
  const patch = 'M17.300 0H100L0 173.300C-20 208-49 235-79 235-108 235-109 208-89 174.700Z';
  return (
    <div className="light" aria-hidden="true">
      <svg viewBox="-110 0 210 240">
        <defs>
          <linearGradient id="fall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffb92b" stopOpacity="1" />
            <stop offset=".5" stopColor="#ffb92b" stopOpacity=".36" />
            <stop offset="1" stopColor="#ffb92b" stopOpacity=".1" />
          </linearGradient>
          <linearGradient id="near" x1="0" y1="0" x2="0" y2="1">
            <stop offset=".02" stopColor="#fff" />
            <stop offset=".5" stopColor="#000" />
          </linearGradient>
          <linearGradient id="far" x1="0" y1="0" x2="0" y2="1">
            <stop offset=".02" stopColor="#000" />
            <stop offset=".5" stopColor="#fff" />
          </linearGradient>
          <mask id="sharp" maskUnits="userSpaceOnUse" x="-120" y="0" width="230" height="250">
            <path fill="url(#near)" d="M-120 0h230v250h-230z" />
          </mask>
          <mask id="soft" maskUnits="userSpaceOnUse" x="-120" y="0" width="230" height="250">
            <path fill="url(#far)" d="M-120 0h230v250h-230z" />
          </mask>
          <filter id="blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.400" />
          </filter>
        </defs>
        <g mask="url(#sharp)">
          <path d={patch} fill="url(#fall)" />
        </g>
        <g mask="url(#soft)">
          <path d={patch} fill="url(#fall)" filter="url(#blur)" />
        </g>
      </svg>
    </div>
  );
}
