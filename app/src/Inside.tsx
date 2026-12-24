import { isAddress } from 'viem';
import { useState } from 'react';
import { faultOf, twin } from './check';
import { dollars, short, since, when, zec } from './money';
import type { Side } from './motion';
import { Paste } from './Paste';
import { cost, type Part } from './plan';
import { total, ZEC_PRICE, type Book } from './sample';

interface Props {
  book: Book;
  side: Side;
  to: string;
  hours: number;
  parts: Part[];
  left: number;
  /** when payouts to other wallets leave */
  others: number[];
  onRoute: (id: string) => void;
  onTo: (id: string) => void;
  onHours: (h: number) => void;
  /** Adds a wallet and returns its id */
  onAdd: (address: string) => string;
  onApprove: () => void;
}

/** The private side: nothing here is on chain in a form that leads back to the owner. */
export function Inside({ book, side, to, hours, parts, left, others, onRoute, onTo, onHours, onAdd, onApprove }: Props) {
  if (side === 'route') {
    return (
      <div className="pane">
        <Another title="New money goes to" book={book} onDone={(address) => onRoute(onAdd(address))} />
        <div role="radiogroup" aria-label="New money goes to">
          <Option on={book.route === 'stay'} name="Your private balance" note="stays as ZEC" onClick={() => onRoute('stay')} />
          {book.wallets
            .filter((w) => !w.linked)
            .map((w) => (
              <Option key={w.id} on={book.route === w.id} name={w.name} note={short(w.address)} onClick={() => onRoute(w.id)} />
            ))}
        </div>
        <p className="quiet note">Money lands in your private balance first. You approve each trip on from there.</p>
      </div>
    );
  }
  if (side === 'send') {
    const wallet = book.wallets.find((w) => w.id === to);
    const pair = parts.length ? twin(total(parts) + total(wallet?.coming ?? []), book.payments) : undefined;
    return (
      <div className="pane">
        <Another title="To" book={book} onDone={(address) => onTo(onAdd(address))} />
        <div role="radiogroup" aria-label="Send to">
          {book.wallets.map((w) => (
            <Option key={w.id} on={to === w.id} name={w.name} note={w.linked ? 'tied to your old address' : short(w.address)} warn={w.linked} onClick={() => onTo(w.id)} />
          ))}
        </div>
        {pair && (
          <p className="lit note">
            ${dollars(pair.usd)} came in {since(pair.gone!)}. Send more or less than that, or the two can be paired.
          </p>
        )}
        <When hours={hours} parts={parts} others={others} onHours={onHours} />
        <p className="tally">
          <span>{parts.length ? parts.map((p) => `$${p.usd.toLocaleString('en-US')}`).join(' + ') : 'Round amounts only'}</span>
          <span>{parts.length ? `costs about $${dollars(cost(parts))}` : ''}</span>
        </p>
        {parts.length > 0 && left >= 0.01 && <p className="quiet">${dollars(left)} stays behind. Odd amounts stand out.</p>}
        {parts.length > 0 && hours > 0 && others.length > 0 && (
          <p className="quiet">Grey marks go to other wallets, at least an hour away from these.</p>
        )}
      </div>
    );
  }
  return (
    <ul className="rows wallets">
      <li>
        <span>Private balance</span>
        <span className="quiet">{zec(book.balance, ZEC_PRICE)}</span>
        <span className="end">${dollars(book.balance)}</span>
      </li>
      {book.wallets
        .filter((w) => !w.linked)
        .map((w) => (
          <li key={w.id}>
            <span>{w.name}</span>
            {book.route === w.id && book.waiting >= 10 ? (
              <button className="text lit" onClick={onApprove}>
                Approve ${dollars(book.waiting)}
              </button>
            ) : w.coming.length ? (
              <span className="lit">${dollars(total(w.coming))} on the way</span>
            ) : (
              <span className="quiet">{short(w.address)}</span>
            )}
            <span className="end">${dollars(w.usd)}</span>
          </li>
        ))}
    </ul>
  );
}

function Option({ on, name, note, warn, onClick }: { on: boolean; name: string; note?: string; warn?: string; onClick: () => void }) {
  return (
    <button className="option" role="radio" aria-checked={on} onClick={onClick}>
      <svg viewBox="0 0 12 18" aria-hidden="true">
        <path d="M.75 17.250V6a5.250 5.250 0 0 1 10.500 0v11.250z" />
      </svg>
      <span>{name}</span>
      {note && <span className={warn ? 'end lit' : 'end quiet'}>{note}</span>}
      {warn && on && <span className="warn lit">{warn}</span>}
    </button>
  );
}

/** The heading of a list of wallets, with a way to add one that is not on it yet. */
function Another({ title, book, onDone }: { title: string; book: Book; onDone: (address: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <h2>
        {title}
        <button className="text" onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Another wallet'}
        </button>
      </h2>
      {open && (
        <Paste
          label="The BNB address of another wallet"
          hint="Paste its BNB address"
          fault={(text) => faultOf(text, book)}
          whole={(text) => isAddress(text)}
          onDone={(address) => {
            setOpen(false);
            onDone(address);
          }}
        />
      )}
    </>
  );
}

function When({ hours, parts, others, onHours }: { hours: number; parts: Part[]; others: number[]; onHours: (h: number) => void }) {
  const now = Date.now();
  const end = parts.at(-1);
  const left = (at: number) => `${((at - now) / 36e5 / 72) * 100}%`;
  return (
    <div className="when">
      <h2>
        <label htmlFor="when">Leaves</label>
        <span>{hours === 0 ? 'now, the easiest to match' : end ? `in ${parts.length} parts, by ${moment(end.at)}` : `over ${hours} hours`}</span>
      </h2>
      <div className="line">
        {hours > 0 && others.map((at) => at > now && at < now + 72 * 36e5 && <i key={at} className="other" style={{ left: left(at) }} />)}
        {hours > 0 && parts.map((p, i) => <i key={i} style={{ left: left(p.at) }} />)}
        <input id="when" type="range" min={0} max={72} step={6} value={hours} aria-valuetext={hours ? `over ${hours} hours` : 'now'} onChange={(e) => onHours(+e.target.value)} style={{ '--at': hours / 72 } as React.CSSProperties} />
      </div>
      <p className="ends quiet" aria-hidden="true">
        <span>now</span>
        <span>3 days</span>
      </p>
    </div>
  );
}

/** "23:10 today", "04:25 on Saturday" */
function moment(at: number) {
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === new Date(at).toDateString() ? `${time} today` : `${time} on ${when(at, at + 2 * 864e5)}`;
}
