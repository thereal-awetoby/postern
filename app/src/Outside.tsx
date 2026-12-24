import { useMemo, useState } from 'react';
import { encode } from 'uqr';
import { faultOfZcash } from './check';
import { Badge, Pick, Row, Switch } from './Controls';
import { Icon } from './Icon';
import { dollars, short, when } from './money';
import { Paste } from './Paste';
import { overLimit, type Book, type Payment } from './sample';
import { Token } from './Token';
import { shielded } from './zcash.ts';

type State = 'gone' | 'passing' | 'shown' | 'over' | 'ready';

export const stateOf = (book: Book, p: Payment, passing: number | null): State =>
  p.id === passing ? 'passing' : p.gone ? 'gone' : !book.door.open ? 'shown' : overLimit(book, p) ? 'over' : book.door.auto ? 'shown' : 'ready';

const words: Record<State, string> = {
  gone: 'Went through',
  passing: 'Going through',
  shown: 'On show',
  over: 'Over the limit, waits a day',
  ready: 'Waiting for you',
};

interface Watch {
  book: Book;
  passing: number | null;
  onPass: (id: number) => void;
}

/** What is happening to the oldest payment that is still out here, or a way to make one. */
export function Status({ book, passing, onPass, onPay }: Watch & { onPay: () => void }) {
  const p = book.payments.findLast((x) => !x.gone);
  if (!p) {
    return (
      <button className="pill" key="pay" onClick={onPay}>
        <i>
          <Icon name="plus" />
        </i>
        Pay it $120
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
  return (
    <ul className="card list" aria-label="Payments">
      {book.payments.map((p) => {
        const state = stateOf(book, p, passing);
        return (
          <li key={p.id}>
            <Row
              picture={<Token name={p.token} mark={p.gone ? 'check' : 'receive'} />}
              title={`From ${short(p.from)}`}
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
                    <small>{when(p.at)}</small>
                  </>
                )
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

const STEP = 500;

export function DoorRules({ book, onDoor }: { book: Book; onDoor: (change: Partial<Book['door']>) => void }) {
  const { door } = book;
  const [moving, setMoving] = useState(false);
  const [trimmed, setTrimmed] = useState(false);
  return (
    <>
      <ul className="card list">
        <li>
          <Row
            picture={<Badge name="door" />}
            title="Door"
            note={door.open ? 'Open, money goes through' : 'Shut, money stays on show'}
            end={<Switch label="Door open" on={door.open} onChange={(open) => onDoor({ open })} />}
          />
        </li>
        <li>
          <Row
            picture={<Badge name="gauge" />}
            title="Daily limit"
            note={`$${door.used.toLocaleString('en-US')} used today`}
            end={
              <span className="stepper">
                <button aria-label={`Lower the limit by $${STEP}`} disabled={door.perDay <= STEP} onClick={() => onDoor({ perDay: door.perDay - STEP })}>
                  <Icon name="minus" />
                </button>
                <output>${door.perDay.toLocaleString('en-US')}</output>
                <button aria-label={`Raise the limit by $${STEP}`} onClick={() => onDoor({ perDay: door.perDay + STEP })}>
                  <Icon name="plus" />
                </button>
              </span>
            }
          />
        </li>
        <li>
          <Row
            picture={<Badge name="coins" />}
            title="Swap cost"
            note="At most"
            end={
              <Pick
                label="Most a swap may cost"
                value={door.cost}
                options={[1, 2, 3].map((n) => ({ value: n, name: `${n}%` }))}
                onChange={(cost) => onDoor({ cost })}
              />
            }
          />
        </li>
        <li>
          <Row
            picture={<Badge name="right" />}
            title="Moves"
            end={
              <Pick
                label="When money goes through"
                value={door.auto}
                options={[
                  { value: true, name: 'By itself' },
                  { value: false, name: 'By hand' },
                ]}
                onChange={(auto) => onDoor({ auto })}
              />
            }
          />
        </li>
        <li>
          <Row
            picture={<Token name="ZEC" mark="shield" />}
            title="Becomes ZEC in"
            note={short(door.to)}
            end={
              <button className="small-button" onClick={() => setMoving(!moving)}>
                {moving ? 'Cancel' : 'Change'}
              </button>
            }
          >
            {moving && (
              <Paste
                label="Another Zcash address"
                hint="A Zcash address you use nowhere else"
                fault={faultOfZcash}
                whole={(text) => shielded(text) !== null}
                onDone={(text) => {
                  const to = shielded(text)!;
                  onDoor({ to: to.address });
                  setTrimmed(to.trimmed);
                  setMoving(false);
                }}
              />
            )}
            {trimmed && !moving && <p className="aside">Other addresses were bundled in with that one. They are left out, so nobody can look them up.</p>}
          </Row>
        </li>
      </ul>
      <p className="hint">Anyone can read these limits. Only you can change them.</p>
    </>
  );
}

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
