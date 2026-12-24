import { forwardRef, type CSSProperties } from 'react';

const em = (c: string) => ({ '1': 0.29, ',': 0.21, '.': 0.21 })[c] ?? 0.52;

/** Keeps digits and one point with two decimals, as typed. */
export function tidy(text: string) {
  const [whole, ...rest] = text.replace(/[^\d.]/g, '').split('.');
  const left = whole.replace(/^0+(?=\d)/, '').slice(0, 7);
  return rest.length ? `${left || '0'}.${rest.join('').slice(0, 2)}` : left;
}

const grouped = (text: string) => {
  const [whole, cents] = text.split('.');
  return (whole || '0').replace(/\B(?=(\d{3})+$)/g, ',') + (cents === undefined ? '' : `.${cents}`);
};

/** An amount you can type, set like every other figure on the page. */
export const Amount = forwardRef<HTMLSpanElement, { value: string; label: string; onChange: (v: string) => void }>(
  function Amount({ value, label, onChange }, ref) {
    const text = `$${grouped(value)}`;
    const width = [...text].reduce((sum, c) => sum + em(c), 0.1);
    return (
      <label className="amount" data-empty={!value || undefined}>
        <span className="figure" style={{ '--w': width } as CSSProperties}>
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
          inputMode="decimal"
          autoComplete="off"
          autoFocus={matchMedia('(hover: hover)').matches}
          value={value}
          onChange={(e) => onChange(tidy(e.target.value))}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
    );
  },
);
