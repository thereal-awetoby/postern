import { forwardRef, type CSSProperties } from 'react';
import { parts } from './money';

// Advance widths in em, used to shrink long amounts so they stay on one line.
const wide: Record<string, number> = { '1': 0.29, ',': 0.21, '.': 0.21 };
const em = (text: string) => [...text].reduce((sum, c) => sum + (wide[c] ?? 0.52), 0);

export function figureWidth(value: number) {
  const [main, cents] = parts(value);
  return em(main) + em(cents) * 0.46;
}

/** An amount in dollars, one element per character, so the grains can find each one. */
export const Figure = forwardRef<HTMLSpanElement, { value: number }>(function Figure({ value }, ref) {
  const [main, cents] = parts(value);
  return (
    <span className="figure" style={{ '--w': figureWidth(value) } as CSSProperties}>
      <span className="sr">{main + cents}</span>
      <span ref={ref} aria-hidden="true">
        {[...main].map((c, i) => <span key={i} data-g>{c}</span>)}
        <small>{[...cents].map((c, i) => <span key={i} data-g>{c}</span>)}</small>
      </span>
    </span>
  );
});

/** The same figure showing another value, for measuring before it is on screen. */
export function measured<T>(figure: HTMLElement, value: number, read: (copy: HTMLElement) => T): T {
  const [main, cents] = parts(value);
  const outer = figure.parentElement!;
  const copy = outer.cloneNode(false) as HTMLElement;
  copy.style.cssText = `position:absolute;visibility:hidden;left:${outer.offsetLeft}px;top:${outer.offsetTop}px;--w:${figureWidth(value)}`;
  const glyph = (c: string) => Object.assign(document.createElement('span'), { textContent: c });
  const inner = document.createElement('span');
  const small = document.createElement('small');
  inner.append(...[...main].map(glyph), small);
  small.append(...[...cents].map(glyph));
  inner.querySelectorAll('span').forEach((s) => s.setAttribute('data-g', ''));
  copy.append(inner);
  outer.after(copy);
  const result = read(inner);
  copy.remove();
  return result;
}
