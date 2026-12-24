import { useState } from 'react';
import { encode } from 'uqr';
import { faultOfZcash } from './check';
import { dollars, short, when } from './money';
import type { Side } from './motion';
import { Paste } from './Paste';
import { overLimit, type Book, type Payment } from './sample';
import { shielded } from './zcash.ts';

interface Props {
  book: Book;
  side: Side;
  stranger: boolean;
  passing: number | null;
  go: (side: Side) => void;
  onPay: () => void;
  onPass: (id: number) => void;
  onDoor: (change: Partial<Book['door']>) => void;
}

/** The public side: everything here can be read by anyone. */
export function Outside({ book, side, stranger, passing, go, onPay, onPass, onDoor }: Props) {
  if (side === 'door') return <DoorRules book={book} onDoor={onDoor} />;
  if (side === 'paid') return <GetPaid address={book.address} />;
  return (
    <>
      <div className="lead">
        <p className="what">
          {stranger
            ? 'This is what a stranger can find out about the address.'
            : 'Postern moves money out of a BNB address people know and into wallets they don’t.'}
        </p>
        <p className="actions">
          {stranger ? (
            <>
              <span className="first">{short(book.address)}</span>
              <span className="quiet">its door leads to {short(book.door.to)}</span>
            </>
          ) : (
            <>
              <button className="text first" onClick={() => go('paid')}>
                {short(book.address)}
              </button>
              <button className="text" onClick={onPay}>
                Pay it $120
              </button>
              <button className="text" onClick={() => go('own')}>
                Look up yours
              </button>
            </>
          )}
        </p>
      </div>
      <ul className="rows payments" aria-label="Payments" tabIndex={0}>
        {book.payments.map((p) => (
          <PaymentRow key={p.id} payment={p} state={p.id === passing ? 'passing' : stateOf(book, p)} stranger={stranger} onPass={onPass} />
        ))}
      </ul>
    </>
  );
}

const stateOf = (book: Book, p: Payment) =>
  p.gone ? 'gone' : !book.door.open ? 'shown' : overLimit(book, p) ? 'over' : book.door.auto ? 'shown' : 'ready';

interface RowProps {
  payment: Payment;
  state: 'gone' | 'passing' | 'shown' | 'over' | 'ready';
  stranger: boolean;
  onPass: (id: number) => void;
}

function PaymentRow({ payment: p, state, stranger, onPass }: RowProps) {
  return (
    <li>
      <span>
        {dollars(p.usd)} {p.token}
      </span>
      <span className="quiet wide-only">from {short(p.from)}</span>
      {state === 'ready' && !stranger ? (
        <button className="text end" onClick={() => onPass(p.id)}>
          Let it through
        </button>
      ) : (
        <span className={p.gone ? 'end quiet' : 'end'}>
          {p.gone ? `Gone, ${when(p.gone)}` : state === 'passing' ? 'Going through' : state === 'over' ? 'Over the limit, waits a day' : 'On show'}
        </span>
      )}
      {stranger && p.gone && <span className="trail">Became shielded ZEC. The trail stops there.</span>}
    </li>
  );
}

function DoorRules({ book, onDoor }: { book: Book; onDoor: Props['onDoor'] }) {
  const { door } = book;
  const [moving, setMoving] = useState(false);
  const [trimmed, setTrimmed] = useState(false);
  return (
    <div className="pane rules">
      <h2>The door</h2>
      <ul className="rows">
        <li>
          <span>A swap may cost at most</span>
          <span className="choice end" role="group" aria-label="Most a swap may cost">
            {[1, 2, 3, 5].map((n) => (
              <button key={n} aria-pressed={door.cost === n} onClick={() => onDoor({ cost: n })}>
                {n}%
              </button>
            ))}
          </span>
        </li>
        <li>
          <span>Money goes through</span>
          <span className="choice end" role="group" aria-label="When money goes through">
            <button aria-pressed={door.auto} onClick={() => onDoor({ auto: true })}>
              by itself
            </button>
            <button aria-pressed={!door.auto} onClick={() => onDoor({ auto: false })}>
              when I say
            </button>
          </span>
        </li>
        <li>
          <span>It becomes ZEC in</span>
          <button className="text end" onClick={() => setMoving(!moving)}>
            {short(door.to)}
          </button>
          {moving && (
            <Paste
              label="Another Zcash address"
              hint="Paste a Zcash address you use nowhere else"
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
          {trimmed && !moving && <span className="trail">Other addresses were bundled in with that one. They are left out, so nobody can look them up.</span>}
        </li>
        <li>
          <button className="text" onClick={() => onDoor({ open: !door.open })}>
            {door.open ? 'Close the door' : 'Open the door'}
          </button>
        </li>
      </ul>
      <p className="quiet">Anyone can read these limits. Only you can change them, or where the money goes.</p>
    </div>
  );
}

function GetPaid({ address }: { address: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const { data, size } = encode(address, { ecc: 'M', border: 0 });
  const path = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied('Copied');
    } catch {
      setCopied('This browser did not allow it');
    }
    setTimeout(() => setCopied(null), 1800);
  };
  return (
    <div className="pane paid">
      <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR code of the address">
        <path d={path} />
      </svg>
      <div>
        <h2>0x{address.slice(2).match(/.{4}/g)!.join(' ')}</h2>
        <p className="actions">
          <button className="text" onClick={copy}>
            {copied ?? 'Copy address'}
          </button>
        </p>
        <p className="quiet">USDT and USDC paid here go through by themselves while the door is open.</p>
      </div>
    </div>
  );
}
