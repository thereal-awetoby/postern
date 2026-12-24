import { useMemo, useState } from 'react';
import { encode } from 'uqr';
import { overLimit, tooSmall, type Book, type Payment } from './book';
import { Badge, Proof, Row } from './Controls';
import { Icon } from './Icon';
import { dollars, short, when } from './money';
import { Token } from './Token';

type State = 'gone' | 'passing' | 'shown' | 'over' | 'small' | 'ready';

function stateOf(book: Book, p: Payment, passing: string | null): State {
  if (p.id === passing) return 'passing';
  if (p.gone) return 'gone';
  if (!book.door.open) return 'shown';
  if (overLimit(book, p)) return 'over';
  if (tooSmall(book, p)) return 'small';
  return book.door.auto ? 'shown' : 'ready';
}

const words: Record<State, string> = {
  gone: 'Went through',
  passing: 'Going through',
  shown: 'On show',
  over: 'Over the limit, waits a day',
  small: 'Too small to swap, waits for more',
  ready: 'Waiting for you',
};

interface Watch {
  book: Book;
  passing: string | null;
  onPass: (id: string) => void;
}

/** What is happening to the oldest payment that is still out here, or a way to make one. */
export function Status({ book, passing, payment, paying, onPass, onPay }: Watch & { payment: number; paying?: boolean; onPay: () => void }) {
  const p = book.payments.findLast((x) => !x.gone);
  if (!p) {
    return (
      <button className="pill" key="pay" disabled={paying} onClick={onPay}>
        <i>
          <Icon name="plus" />
        </i>
        {paying ? `$${payment} is on its way` : `Pay it $${payment}`}
      </button>
    );
  }
  const state = stateOf(book, p, passing);
  return (
    <span className="pill" key={p.id} role="status">
      <Token name={p.token} />
      {dollars(p.usd)} {p.token}
      {state === 'ready' ? (
        <button className="small-button gold" onClick={() => onPass(p.id)}>
          Let it through
        </button>
      ) : (
        <span>{words[state].toLowerCase()}</span>
      )}
    </span>
  );
}

/** Every payment the address has had. Anyone can read this list. */
export function Activity({ book, passing, stranger, onPass }: Watch & { stranger: boolean }) {
  const [shown, setShown] = useState<string | null>(null);
  if (!book.payments.length) {
    return (
      <div className="card list">
        <Row picture={<Badge name="receive" />} title="No payments yet" note="They show up here as they come in" />
      </div>
    );
  }
  return (
    <ul className="card list" aria-label="Payments">
      {book.payments.map((p) => {
        const state = stateOf(book, p, passing);
        const row = (
          <Row
            picture={<Token name={p.token} mark={p.gone ? 'check' : 'receive'} />}
            title={p.from ? `From ${short(p.from)}` : 'Was here before'}
            note={stranger && p.gone ? 'Into shielded ZEC' : words[state]}
            end={
              state === 'ready' && !stranger ? (
                <button className="small-button gold" onClick={() => onPass(p.id)}>
                  Let it through
                </button>
              ) : (
                <>
                  <b>
                    {dollars(p.usd)} {p.token}
                  </b>
                  {p.at > 0 && <small>{when(p.at)}</small>}
                </>
              )
            }
          />
        );
        return (
          <li key={p.id}>
            {p.trip ? (
              <>
                <button className="press" aria-expanded={shown === p.id} onClick={() => setShown(shown === p.id ? null : p.id)}>
                  {row}
                </button>
                {shown === p.id && <Trip trip={p.trip} />}
              </>
            ) : (
              row
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Both halves of a trip, each with the page where anyone can check it. */
const Trip = ({ trip }: { trip: NonNullable<Payment['trip']> }) => (
  <ol className="trip">
    <li>
      <span>Left on BNB testnet</span>
      <Proof on="bnb" tx={trip.bnb} />
    </li>
    <li data-waiting={!trip.done || undefined}>
      <span>
        {trip.done ? 'Arrived as' : 'On its way as'} {trip.zec.toFixed(4)} ZEC
      </span>
      {trip.zcash && <Proof on="zcash" tx={trip.zcash} />}
    </li>
  </ol>
);

/** A QR code with round dots, and the door in the middle of it. */
function Code({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    // Q can lose a quarter of its dots, and the door hides far fewer.
    const { data, size } = encode(text, { ecc: 'Q', border: 0 });
    const middle = (size - 1) / 2;
    const corner = (x: number, y: number) => (x < 7 || x > size - 8) && (y < 7 || y > size - 8) && !(x > 7 && y > 7);
    let path = '';
    data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on && !corner(x, y) && Math.hypot(x - middle, y - middle) > 4.1) path += `M${x + 0.02} ${y + 0.5}a.48.48 0 1 0 .96 0a.48.48 0 1 0-.96 0z`;
      }),
    );
    return { size, path };
  }, [text]);
  const corners = [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ];
  return (
    <svg className="code" viewBox={`-.5 -.5 ${size + 1} ${size + 1}`} role="img" aria-label="QR code of the address">
      <path d={path} />
      {corners.map(([x, y]) => (
        <g key={`${x} ${y}`} transform={`translate(${x} ${y})`}>
          <rect x=".5" y=".5" width="6" height="6" rx="1.9" fill="none" stroke="currentColor" />
          <rect x="2" y="2" width="3" height="3" rx=".95" />
        </g>
      ))}
      <svg x={size / 2 - 3} y={size / 2 - 3} width="6" height="6" viewBox="0 0 42 42">
        <Mark />
      </svg>
    </svg>
  );
}

/** The door on its tile. */
export const Mark = () => (
  <>
    <defs>
      <linearGradient id="mark-tile" x1="0" y1="0" x2=".5" y2="1">
        <stop stopColor="#323136" />
        <stop offset="1" stopColor="#111113" />
      </linearGradient>
      <linearGradient id="mark-light" x1="0" y1="1" x2="0" y2="0">
        <stop stopColor="#fff0c4" />
        <stop offset=".5" stopColor="#ffbe3d" />
        <stop offset="1" stopColor="#ea8d06" />
      </linearGradient>
    </defs>
    <rect width="42" height="42" rx="14" fill="url(#mark-tile)" />
    <path fill="url(#mark-light)" d="M11 42V23a10 10 0 0 1 20 0v19z" />
  </>
);

export function GetPaid({ address }: { address: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const say = (text: string) => {
    setCopied(text);
    setTimeout(() => setCopied(null), 1800);
  };
  return (
    <div className="card paid">
      <Code text={address} />
      <p className="address">
        0x{address.slice(2, 22).match(/.{4}/g)!.join(' ')}
        <br />
        {address.slice(22).match(/.{4}/g)!.join(' ')}
      </p>
      <div className="pair">
        <button className="button dark" onClick={() => navigator.clipboard.writeText(address).then(() => say('Copied'), () => say('Not allowed here')).catch(() => say('Not allowed here'))}>
          <Icon name={copied === 'Copied' ? 'check' : 'copy'} />
          {copied ?? 'Copy'}
        </button>
        {'share' in navigator && (
          <button className="button pale" onClick={() => navigator.share({ text: address }).catch(() => {})}>
            <Icon name="share" />
            Share
          </button>
        )}
      </div>
      <p className="accepts">
        <span>
          <Token name="USDT" />
          <Token name="USDC" />
        </span>
        USDT and USDC paid here go through by themselves while the door is open.
      </p>
    </div>
  );
}
