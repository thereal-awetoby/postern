import type { CSSProperties, Ref } from 'react';
import { em } from './Figure';

/** Keeps digits and one point with two decimals, as typed. */
export function tidy(text: string) {
  const [whole, ...rest] = text.replace(/[^\d.]/g, '').split('.');
  const left = whole.replace(/^0+(?=\d)/, '').slice(0, 7);
  return rest.length ? `${left || '0'}.${rest.join('').slice(0, 2)}` : left;
}

export const grouped = (text: string) => {
  const [whole, cents] = text.split('.');
  return (whole || '0').replace(/\B(?=(\d{3})+$)/g, ',') + (cents === undefined ? '' : `.${cents}`);
};

/** An amount you can type, set like every other large figure on the page. */
export function Amount({ value, label, over, onChange, ref }: { value: string; label: string; over: boolean; onChange: (v: string) => void; ref?: Ref<HTMLSpanElement> }) {
  const text = `$${grouped(value)}`;
  return (
    <label className="amount" data-empty={!value || undefined} data-over={over || undefined}>
      <span className="figure" style={{ '--w': em(text) + 0.1 } as CSSProperties}>
        <span ref={ref} aria-hidden="true">
          {[...text].map((c, i) => (
            <span key={i} data-g>
              {c}
            </span>
          ))}
        </span>
        <i className="caret" />
      </span>
      <input
        aria-label={label}
        aria-invalid={over}
        inputMode="decimal"
        autoComplete="off"
        autoFocus={matchMedia('(hover: hover)').matches}
        value={value}
        onChange={(e) => onChange(tidy(e.target.value))}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}
