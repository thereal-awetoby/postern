import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms: number) => new Promise((done) => setTimeout(done, still() ? Math.min(ms, 60) : ms));

/** Moves a number to its target like a damped weight. Returns a function that stops it. */
export function spring(from: number, to: number, speed: number, set: (v: number) => void, stiff = 210) {
  if (still()) {
    set(to);
    return () => {};
  }
  let x = from;
  let v = speed;
  let last = performance.now();
  let frame = requestAnimationFrame(function tick(now) {
    let left = Math.min(0.05, (now - last) / 1000);
    last = now;
    for (; left > 0; left -= 0.004) {
      const dt = Math.min(0.004, left);
      v += (-stiff * (x - to) - 2 * Math.sqrt(stiff) * 0.92 * v) * dt;
      x += v * dt;
    }
    if (Math.abs(x - to) < 0.3 && Math.abs(v) < 4) return set(to);
    set(x);
    frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
}

export type Side = 'home' | 'door' | 'paid' | 'own' | 'send' | 'route';

/** Where the wall rests: the side being worked on gets the room. `h` is without the phone's own bar. */
function rest(side: Side, stranger: boolean, h: number, w: number) {
  if (w >= 900) {
    if (stranger) return Math.min(h * 0.64, h - 210);
    return { home: h * (h > 760 ? 0.54 : 0.57), door: h * 0.62, paid: h * 0.62, own: h * 0.62, send: h * 0.42, route: h * 0.42 }[side];
  }
  if (stranger) return Math.min(h * 0.62, h - 150);
  // Just enough for the door and the sign above it.
  if (side === 'send' || side === 'route') return Math.min(90, Math.max(50, w * 0.144)) * 1.5 + 46;
  if (side === 'home') return Math.max(300, h * (h > 760 ? 0.485 : 0.495));
  return h - 122;
}

/** The wall between the two sides. It can be dragged, and it moves by itself when the side changes. */
export function useWall(stage: RefObject<HTMLElement | null>, side: Side, stranger: boolean) {
  const at = useRef(0);
  const stop = useRef(() => {});
  const grip = useRef<{ y: number; from: number; last: number; time: number; speed: number } | null>(null);

  const set = useCallback((v: number) => {
    at.current = v;
    stage.current?.style.setProperty('--s', `${v.toFixed(2)}px`);
    stage.current?.querySelector('[role=separator]')?.setAttribute('aria-valuenow', String(Math.round((v / innerHeight) * 100)));
  }, [stage]);
  const notch = useCallback(() => parseFloat(getComputedStyle(stage.current!).getPropertyValue('--notch')) || 0, [stage]);
  const home = useCallback(() => Math.round(notch() + rest(side, stranger, innerHeight - notch(), innerWidth)), [notch, side, stranger]);
  const go = useCallback((to: number, speed = 0) => {
    stop.current();
    stop.current = spring(at.current, to, speed, set);
  }, [set]);

  useLayoutEffect(() => {
    if (at.current) go(home());
    else set(home());
  }, [go, home, set]);

  useEffect(() => {
    const resize = () => {
      stop.current();
      set(home());
    };
    addEventListener('resize', resize);
    return () => removeEventListener('resize', resize);
  }, [home, set]);

  const range = () => (innerWidth >= 900 ? [innerHeight * 0.4, innerHeight * 0.7] : [184 + notch(), innerHeight - 196]);
  const clamp = (v: number) => Math.min(range()[1], Math.max(range()[0], v));

  return {
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (side !== 'home' || stranger) return;
      stop.current();
      e.currentTarget.setPointerCapture(e.pointerId);
      grip.current = { y: e.clientY, from: at.current, last: e.clientY, time: e.timeStamp, speed: 0 };
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      const g = grip.current;
      if (!g) return;
      const dt = Math.max(1, e.timeStamp - g.time);
      g.speed = 0.7 * g.speed + 0.3 * (((e.clientY - g.last) / dt) * 1000);
      g.last = e.clientY;
      g.time = e.timeStamp;
      set(clamp(g.from + e.clientY - g.y));
    },
    onPointerUp() {
      const g = grip.current;
      if (!g) return;
      grip.current = null;
      const aim = at.current + g.speed * 0.18;
      const stops = [range()[0], home(), range()[1]];
      go(Math.round(stops.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a))), g.speed);
    },
    onKeyDown(e: React.KeyboardEvent) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      go(clamp(at.current + (e.key === 'ArrowUp' ? -80 : 80)));
    },
  };
}
