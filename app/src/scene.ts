import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import type { DoorHandle } from './Door';
import { HEIGHT, WIDTH } from './leaf';
import { Light } from './light';

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms: number) => new Promise((done) => setTimeout(done, still() ? Math.min(ms, 60) : ms));

/** intro comes first. Four are worked on in public, and the last four in private. */
export type Side = 'intro' | 'home' | 'activity' | 'paid' | 'door' | 'own' | 'send' | 'route' | 'prove' | 'connect';
export const inPublic = (side: Side) => side === 'activity' || side === 'paid' || side === 'door' || side === 'own';
export const inPrivate = (side: Side) => side === 'send' || side === 'route' || side === 'prove' || side === 'connect';

interface Pose {
  /** where the wall stands, from the top of the page */
  wall: number;
  /** the width of the opening, and where its middle is across the page */
  size: number;
  at: number;
  /** 0 shut, 1 open */
  open: number;
}
type Part = keyof Pose;

/** How stiff each part is, how fast it settles (1 does not overshoot), and when it counts as still. */
const feel: Record<Part, [stiff: number, damp: number, still: number]> = {
  wall: [190, 0.92, 0.25],
  size: [80, 1, 0.05],
  at: [80, 1, 0.25],
  open: [34, 0.74, 0.0005],
};

const between = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const doorway = (size: number) => (size * (HEIGHT + 12)) / WIDTH;
/** The cards on a wide page stand in a column of this width. The stylesheet has the same rule. */
const column = (w: number) => between(w * 0.3, 360, 430);

/** Where things rest for a page of this size. `top` is what the phone keeps for itself. */
export function rest(w: number, full: number, top: number, side: Side, stranger: boolean) {
  const h = full - top;
  const wide = w >= 900;
  const short = h <= (wide ? 780 : 760);
  const figure = between(Math.min(w * 0.076, h * (short ? 0.115 : 0.13)), 56, 124);
  // What a tall phone has left over. Some of it goes around the balances, in the stylesheet too.
  const air = Math.max(0, h - 850);
  const size = wide ? between(h * (short ? 0.118 : 0.135), 64, 150) : short ? (w < 350 ? 50 : 58) : Math.min(90, 78 + air * 0.05);
  // The bar, the public balance and the door, one under the other.
  const home = wide ? top + Math.max(h * 0.53, (short ? 142 : 180) + figure + doorway(size)) : top + (short ? 62 + 112 : 72 + 152) + air * 0.24 + doorway(size) + 8;
  // The door either stays under the public balance or rises far enough for it to be gone.
  const lift = (to: number) => (to >= home ? home : Math.max(top + doorway(size) + 12, Math.min(to, home - 36)));
  const up = lift(wide ? full - 470 : 0);
  const down = wide ? Math.max(home, Math.min(full - 130, 570)) : full - (short ? 112 : 140);

  let pose = { wall: home, size, at: wide ? (w - column(w) - 24) / 2 : w / 2 };
  if (side === 'intro' || (side === 'connect' && wide)) {
    const list = side === 'connect';
    pose = {
      wall: list ? Math.min(top + h * 0.6, full - (short ? 352 : 376)) : top + h * (wide ? 0.7 : 0.68),
      size: wide ? between(h * (list ? 0.15 : 0.2), list ? 64 : 100, 200) : between(Math.min(w * 0.38, h * 0.165), 70, 150),
      at: w / 2,
    };
  } else if (stranger) pose.wall = wide ? home : top + Math.min(h * 0.71, h - 240);
  else if (inPublic(side)) pose.wall = down;
  else if (side === 'send') pose.wall = up;
  else if (side === 'prove') pose.wall = lift(wide ? full - 620 : 0);
  else if (side === 'route') pose.wall = lift(full - (wide && !short ? 400 : 384));
  else if (side === 'connect') pose.wall = lift(full - 340);
  return { ...pose, home, up, down };
}

/** Moves the wall, the door and the light. One loop, outside React. */
class Scene {
  pose: Pose;
  goal: Pose;
  held = false;
  private flared = 0;
  private speed: Pose = { wall: 0, size: 0, at: 0, open: 0 };
  private light: Light | null = null;
  private frame = 0;
  private last = 0;
  private drawn = 0;
  range = { home: 0, up: 0, down: 0 };

  constructor(private stage: HTMLElement, private door: DoorHandle, floor: HTMLCanvasElement, start: Pose) {
    this.pose = { ...start };
    this.goal = { ...start };
    const lit = () => {
      delete stage.dataset.still;
      this.light = new Light(floor);
    };
    const without = () => {
      this.light = null;
      stage.dataset.still = '';
    };
    try {
      lit();
    } catch {
      without();
    }
    // A phone may take the graphics away while the page is in the background, and give them back later.
    floor.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      without();
    });
    floor.addEventListener('webglcontextrestored', () => {
      lit();
      this.wake();
    });
  }

  fit() {
    this.light?.fit();
  }

  go(goal: Partial<Pose>, now = false) {
    Object.assign(this.goal, goal);
    if (now || still()) {
      Object.assign(this.pose, goal);
      for (const key in goal) this.speed[key as Part] = 0;
      this.show();
    }
    this.wake();
  }

  push(wall: number) {
    this.speed.wall = wall;
  }

  /** The light swells for a moment. */
  flare() {
    this.flared = performance.now();
  }

  wake() {
    if (this.frame) return;
    this.last = performance.now();
    this.show();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private tick = (now: number) => {
    let moving = false;
    const passed = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const key of Object.keys(feel) as Part[]) {
      if (key === 'wall' && this.held) continue;
      const [stiff, damp, calm] = feel[key];
      const to = this.goal[key];
      let x = this.pose[key];
      let v = this.speed[key];
      if (x === to && !v) continue;
      for (let left = passed; left > 0; left -= 0.004) {
        const dt = Math.min(0.004, left);
        v += (-stiff * (x - to) - 2 * Math.sqrt(stiff) * damp * v) * dt;
        x += v * dt;
      }
      if (Math.abs(x - to) < calm && Math.abs(v) < calm * 12) [x, v] = [to, 0];
      else moving = true;
      this.pose[key] = x;
      this.speed[key] = v;
    }
    if (moving || this.held) this.show();
    // Between moves only the dust and the haze change, and thirty times a second is enough for them.
    if (moving || this.held || now - this.drawn > 32) {
      this.drawn = now;
      const since = this.flared ? (now - this.flared) / 420 : 0;
      this.light?.draw(now / 1000, { open: this.pose.open, width: this.pose.size, at: this.pose.at, flare: since * Math.exp(1 - since) });
    }
    this.frame = moving || this.held || (this.light && !still()) ? requestAnimationFrame(this.tick) : 0;
  };

  private show() {
    const { wall, size, at, open } = this.pose;
    const { home, up, down } = this.range;
    const css = this.stage.style;
    css.setProperty('--s', `${wall.toFixed(2)}px`);
    css.setProperty('--size', `${size.toFixed(2)}px`);
    css.setProperty('--at', `${at.toFixed(2)}px`);
    css.setProperty('--up', between((home - wall) / Math.max(1, home - up), 0, 1).toFixed(3));
    css.setProperty('--met', between((home - wall) / 36, 0, 1).toFixed(3));
    css.setProperty('--down', between((wall - home) / Math.max(1, down - home), 0, 1).toFixed(3));
    css.setProperty('--shine', between(open * 1.7 - 0.5, 0, 1).toFixed(3));
    this.door.swing(open);
  }
}

interface Setup {
  stage: RefObject<HTMLElement | null>;
  door: RefObject<DoorHandle | null>;
  floor: RefObject<HTMLCanvasElement | null>;
  side: Side;
  stranger: boolean;
  open: boolean;
  /** the wall was let go of at the far end of the public side */
  onDown: () => void;
  /** it was let go of anywhere else while that side had the room */
  onHome: () => void;
}

/** Puts the scene on the page and lets the wall be dragged. */
export function useScene({ stage, door, floor, side, stranger, open, onDown, onHome }: Setup) {
  const scene = useRef<Scene>(null);
  const dragged = useRef(false);
  const lifted = useRef(false);

  const lift = useCallback((on: boolean) => {
    lifted.current = on;
    if (on) stage.current!.dataset.lifted = '';
    else delete stage.current!.dataset.lifted;
  }, [stage]);

  const place = useCallback(() => {
    const top = parseFloat(getComputedStyle(stage.current!).getPropertyValue('--notch')) || 0;
    const r = rest(innerWidth, innerHeight, top, side, stranger);
    if (lifted.current && side === 'home' && !stranger) r.wall = r.up;
    return r;
  }, [stage, side, stranger]);

  useLayoutEffect(() => {
    lift(false);
    const { wall, size, at, ...range } = place();
    const first = !scene.current;
    scene.current ??= new Scene(stage.current!, door.current!, floor.current!, { wall, size, at, open: 0 });
    scene.current.range = range;
    scene.current.go({ wall, size, at }, first);
  }, [place, lift, stage, door, floor]);

  useEffect(() => scene.current!.go({ open: open ? 1 : 0 }), [open]);

  useEffect(() => {
    const fit = () => {
      const { wall, size, at, ...range } = place();
      scene.current!.range = range;
      scene.current!.fit();
      scene.current!.go({ wall, size, at }, true);
    };
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [place]);
  useEffect(() => () => scene.current?.stop(), []);

  const flare = useCallback(() => scene.current?.flare(), []);
  const grip = useMemo(() => {
    const free = (side === 'home' || side === 'activity') && !stranger;
    return {
      onPointerDown(e: React.PointerEvent) {
        dragged.current = false;
        if (!free || e.button) return;
        const s = scene.current!;
        const from = s.pose.wall;
        let start = e.clientY;
        let last = start;
        let time = e.timeStamp;
        let speed = 0;
        // On the window, because a quick flick leaves the wall behind before its first move is reported.
        const move = (e: PointerEvent) => {
          if (!dragged.current) {
            if (Math.abs(e.clientY - start) < 6) return;
            start = e.clientY - Math.sign(e.clientY - start) * Math.min(6, Math.abs(e.clientY - start));
            dragged.current = true;
            s.held = true;
            stage.current!.dataset.held = '';
            s.wake();
          }
          const passed = Math.max(1, e.timeStamp - time);
          speed = 0.7 * speed + 0.3 * (((e.clientY - last) / passed) * 1000);
          last = e.clientY;
          time = e.timeStamp;
          s.pose.wall = between(from + e.clientY - start, s.range.up, s.range.down);
        };
        const end = () => {
          removeEventListener('pointermove', move);
          removeEventListener('pointerup', end);
          removeEventListener('pointercancel', end);
          if (!dragged.current) return;
          s.held = false;
          delete stage.current!.dataset.held;
          const { up, home, down } = s.range;
          const aim = s.pose.wall + speed * 0.16;
          const to = [up, home, down].reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a));
          lift(to === up && up !== home);
          s.push(speed);
          if (to === down && side === 'home') onDown();
          else if (to !== down && side === 'activity') onHome();
          s.go({ wall: to });
        };
        addEventListener('pointermove', move);
        addEventListener('pointerup', end);
        addEventListener('pointercancel', end);
      },
      onClickCapture(e: React.MouseEvent) {
        // The end of a drag is not a press on the door.
        if (dragged.current) e.stopPropagation();
        dragged.current = false;
      },
    };
  }, [side, stranger, stage, lift, onDown, onHome]);
  return { grip, flare };
}

/** Moves one number to its target like a damped weight. Returns a function that stops it. */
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
