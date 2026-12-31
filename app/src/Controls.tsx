import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import bnb from './tokens/bnb.svg';
import zec from './tokens/zec.svg';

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

const chains = {
  bnb: { name: 'BNB', logo: bnb, explorer: 'https://testnet.bscscan.com/tx/' },
  zcash: { name: 'Zcash', logo: zec, explorer: 'https://testnet.zcashexplorer.app/transactions/' },
};

/** Opens a transaction where anyone can check it. */
export function Proof({ on, tx }: { on: keyof typeof chains; tx: string }) {
  const { name, logo, explorer } = chains[on];
  return (
    <a className="small-button" href={explorer + tx} target="_blank" rel="noreferrer">
      <img src={logo} alt="" />
      {name}
      <Icon name="send" />
    </a>
  );
}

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
