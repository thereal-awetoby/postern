import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/** One line of a card: a picture, two lines on the left, and something on the right. */
export function Row({ picture, title, note, end, children }: { picture: ReactNode; title: ReactNode; note?: ReactNode; end?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <span className="row-main">
        {picture}
        <span className="row-text">
          <b>{title}</b>
          {note && <small>{note}</small>}
        </span>
        {end && <span className="row-end">{end}</span>}
      </span>
      {children}
    </>
  );
}

export const Badge = ({ name }: { name: IconName }) => (
  <span className="badge">
    <Icon name={name} />
  </span>
);

const explorers = { bnb: 'https://testnet.bscscan.com/tx/', zcash: 'https://testnet.zecblock.com/tx/' };

/** Opens a transaction where anyone can check it. */
export const Proof = ({ on, tx }: { on: keyof typeof explorers; tx: string }) => (
  <a className="small-button" href={explorers[on] + tx} target="_blank" rel="noreferrer">
    {on === 'bnb' ? 'BNB' : 'Zcash'}
    <Icon name="send" />
  </a>
);

interface PickProps<T> {
  label: string;
  value: T;
  options: { value: T; name: string }[];
  onChange: (value: T) => void;
}

/** A few choices side by side, with the chosen one raised. */
export function Pick<T extends string | number | boolean>({ label, value, options, onChange }: PickProps<T>) {
  const at = options.findIndex((o) => o.value === value);
  return (
    <span className="pick" role="group" aria-label={label} style={{ '--n': options.length, '--i': at } as React.CSSProperties}>
      {options.map((o) => (
        <button key={String(o.value)} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.name}
        </button>
      ))}
    </span>
  );
}

export const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
    <i />
  </button>
);
