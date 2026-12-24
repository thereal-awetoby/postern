import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { DoorHandle } from './Door';
import { measured } from './Figure';
import { Grains, read } from './grains';
import { still } from './scene';

interface Places {
  stage: RefObject<HTMLElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  door: RefObject<DoorHandle | null>;
  /** the amounts: outside the door, behind it, and the one being typed */
  outer: RefObject<HTMLSpanElement | null>;
  inner: RefObject<HTMLSpanElement | null>;
  typed: RefObject<HTMLSpanElement | null>;
}

/** Everything the grains do: carry money through the door, hide an amount, and pour one out. */
export function useGrains({ stage, canvas, door, outer, inner, typed }: Places) {
  const grains = useRef<Grains>(null);
  const pouring = useRef<ReturnType<Grains['pour']>>(null);

  useEffect(() => {
    const g = new Grains(canvas.current!);
    grains.current = g;
    const fit = () => g.fit();
    addEventListener('resize', fit);
    return () => {
      g.clear();
      removeEventListener('resize', fit);
    };
  }, [canvas]);

  /** The amount outside falls in at the door and becomes `total` behind it. Then `done` puts the new state on the page. */
  const cross = useCallback(
    async (total: number, done: () => void) => {
      const [a, z, g] = [outer.current, inner.current, grains.current];
      if (!a || !z || !g) return done();
      await document.fonts.load('500 60px "Overused Grotesk"');
      const before = read(z);
      const next = measured(z, total, read);
      const spans = [...z.querySelectorAll<HTMLElement>('[data-g]')];
      spans.forEach((s, i) => {
        if (!next.some((n) => n.char === before[i].char && n.size === before[i].size && Math.abs(n.x - before[i].x) < 0.5)) s.style.visibility = 'hidden';
      });
      stage.current!.dataset.crossing = '';
      const whole = await g.cross(read(a), before, next, door.current!.opening());
      flushSync(done);
      inner.current?.querySelectorAll<HTMLElement>('[data-g]').forEach((s) => (s.style.visibility = ''));
      delete stage.current!.dataset.crossing;
      // Cut short, the canvas is wiped already and may be in use for something else.
      if (whole) g.clear();
    },
    [stage, door, outer, inner],
  );

  const clear = useCallback(() => grains.current?.clear(), []);

  /** Turns the private balance into dust. The function it returns gathers it again. */
  const cover = useCallback(() => {
    const g = grains.current!;
    const z = inner.current!;
    g.clear();
    const gather = g.cover(read(z), z, !still());
    stage.current!.dataset.covered = '';
    return () => {
      gather().then(() => {
        delete stage.current!.dataset.covered;
        g.clear();
      });
    };
  }, [stage, inner]);

  /** Follows the slide: 0 is the whole amount, 1 is all of it gone through `exit`. */
  const pour = useCallback(
    (p: number, exit: DOMRect) => {
      if (still() || !typed.current || !grains.current) return;
      if (p > 0 && !pouring.current) {
        pouring.current = grains.current.pour(read(typed.current), exit);
        stage.current!.dataset.pouring = '';
      }
      pouring.current?.at(p);
    },
    [stage, typed],
  );
  const calm = useCallback(() => {
    pouring.current?.stop();
    pouring.current = null;
    delete stage.current!.dataset.pouring;
  }, [stage]);

  return { cross, clear, cover, pour, calm };
}
