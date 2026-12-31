import { useState, type CSSProperties } from 'react';
import { isAddress } from 'viem';
import { total, type Book, type Wallet } from './book';
import { faultOf, tieOf, twin, type Reuse } from './check';
import { Badge, Proof, Row } from './Controls';
import { Icon } from './Icon';
import { dollars, short, since, when, zec } from './money';
import { Paste } from './Paste';
import { cost, type Part } from './plan';
import { Token } from './Token';
import noir from './wallets/noir.png';

const cash = (usd: number) => `$${dollars(usd)}`;

interface WalletsProps {
  book: Book;
  /** the part that waits for a yes in the Zcash wallet */
  asking?: string | null;
  onApprove: () => void;
  /** Opens the send page for a wallet. */
  onSend: (id: string) => void;
  /** Sends a part whose time has come. */
  onPart?: (id: string, part: Part) => void;
}

/** The private side at rest: what is shielded, and the wallets nobody can tie to the old address. */
export function Wallets({ book, asking, onApprove, onSend, onPart }: WalletsProps) {
  const waits = (id: string) => book.route === id && book.waiting >= 10;
  const due = (w: Wallet) => onPart && w.coming.find((p) => !p.left && p.at <= Date.now());
  const urgent = (w: Wallet) => +(waits(w.id) || !!due(w));
  return (
    <ul className="card list" aria-label="Your wallets">
      <li>
        <Row
          picture={<Token name="ZEC" mark="shield" />}
          title="Shielded"
          note={book.arriving < 0.01 ? zec(book.balance, book.zec) : <em>{book.unseen ? `Open Noir to see ${cash(book.arriving)} in it` : `${cash(book.arriving)} on the way`}</em>}
          end={
            <>
              <b>{cash(book.balance)}</b>
              <small>Zcash</small>
            </>
          }
        />
      </li>
      {book.wallets
        .filter((w) => !w.linked)
        // The one that waits for a yes comes first, so the button is never out of sight.
        .sort((a, b) => urgent(b) - urgent(a))
        .map((w) => {
          const part = due(w);
          const busy = !!part && part.id === asking;
          const row = (
            <Row
              picture={<Token name={w.holds} mark="BNB" />}
              title={w.name}
              note={busy ? <em>Say yes in your Zcash wallet</em> : (stage(w) ?? short(w.address))}
              end={
                waits(w.id) ? (
                  <button className="small-button gold" onClick={onApprove}>
                    Approve {cash(book.waiting)}
                  </button>
                ) : part && !busy ? (
                  <button className="small-button gold" onClick={() => onPart!(w.id, part)}>
                    Send ${part.usd}
                  </button>
                ) : (
                  <>
                    <b>{cash(w.usd)}</b>
                    <small>
                      {w.usd.toLocaleString('en-US')} {w.holds}
                    </small>
                  </>
                )
              }
            />
          );
          return (
            <li key={w.id}>
              {waits(w.id) || part ? (
                row
              ) : (
                <button className="press" onClick={() => onSend(w.id)}>
                  <span className="sr">{'Send to '}</span>
                  {row}
                </button>
              )}
            </li>
          );
        })}
    </ul>
  );
}

/** What is still to come to a wallet, in a few words. */
function stage({ coming }: Wallet) {
  const gone = coming.filter((p) => p.left || !p.id);
  if (gone.length) return <em>{cash(total(gone))} on the way</em>;
  const next = coming.reduce<Part | null>((a, b) => (a && a.at < b.at ? a : b), null);
  return next && `Next $${next.usd} at ${moment(next.at)}`;
}

/** Where new money ends up once it is private. */
export function Route({ book, onRoute, onAdd }: { book: Book; onRoute: (id: string) => void; onAdd: (address: string) => string }) {
  const [adding, setAdding] = useState(false);
  const choices = [
    { id: 'stay', name: 'Keep it shielded', note: 'Stays as ZEC in your private balance', picture: <Token name="ZEC" mark="shield" /> },
    ...book.wallets.filter((w) => !w.linked).map((w) => ({ id: w.id, name: w.name, note: short(w.address), picture: <Token name={w.holds} mark="BNB" /> })),
  ];
  return (
    <>
      <div className="card list">
        <div role="radiogroup" aria-label="New money goes to">
          {choices.map((c) => (
            <button key={c.id} className="press" role="radio" aria-checked={book.route === c.id} onClick={() => onRoute(c.id)}>
              <Row picture={c.picture} title={c.name} note={c.note} end={<i className="tick">{book.route === c.id && <Icon name="check" />}</i>} />
            </button>
          ))}
        </div>
        {adding ? (
          <NewWallet book={book} onDone={(address) => onRoute(onAdd(address))} />
        ) : (
          <button className="press" onClick={() => setAdding(true)}>
            <Row picture={<Badge name="plus" />} title="Another wallet" note="Paste any BNB address" />
          </button>
        )}
      </div>
      <p className="hint">Money lands in your private balance first. You approve each trip on from there.</p>
    </>
  );
}

const NewWallet = ({ book, onDone }: { book: Book; onDone: (address: string) => void }) => (
  <Paste label="The BNB address of another wallet" hint="Its BNB address" fault={(text) => faultOf(text, book)} whole={(text) => isAddress(text)} onDone={onDone} />
);

interface SendProps {
  book: Book;
  /** what Noir's address was seen next to before */
  reuse: Reuse;
  to: string;
  hours: number;
  parts: Part[];
  /** the odd amount that does not leave */
  left: number;
  /** when payouts to other wallets leave */
  others: Part[];
  onTo: (id: string) => void;
  onHours: (h: number) => void;
  onAdd: (address: string) => string;
  /** Takes a part off the plan. */
  onDrop?: (id: string, part: Part) => void;
  /** Opens the page that proves where a wallet's money came from. */
  onProve: (id: string) => void;
}

export function Send({ book, reuse, to, hours, parts, left, others, onTo, onHours, onAdd, onDrop, onProve }: SendProps) {
  const [adding, setAdding] = useState(!book.wallets.length);
  const wallet = book.wallets.find((w) => w.id === to);
  const tie = wallet && tieOf(wallet, book);
  const pair = parts.length ? twin(total(parts) + total(wallet?.coming ?? []), book.payments) : undefined;
  return (
    <>
      {book.wallets.length > 0 && (
        <div className="people" role="radiogroup" aria-label="Send to">
          {book.wallets.map((w) => (
            <button key={w.id} role="radio" aria-checked={to === w.id} onClick={() => onTo(w.id)}>
              <Token name={w.holds} mark={tieOf(w, book) ? 'alert' : 'BNB'} />
              {w.name}
            </button>
          ))}
          <button aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Badge name={adding ? 'close' : 'plus'} />
            New
          </button>
        </div>
      )}
      {adding && (
        <div className="card">
          <NewWallet
            book={book}
            onDone={(address) => {
              setAdding(false);
              onTo(onAdd(address));
            }}
          />
        </div>
      )}
      {reuse && <NewAddress seen={reuse} />}
      {tie && <Warning>{tie}</Warning>}
      {pair && (
        <Warning>
          {cash(pair.usd)} came in {since(pair.gone!)}. Send more or less than that, or the two can be paired.
        </Warning>
      )}
      <Leaving hours={hours} parts={parts} left={left} others={others} fresh={wallet?.used === false && !tie && !wallet.coming.length && !wallet.came.length} onHours={onHours} />
      {wallet && <Planned wallet={wallet} onDrop={onDrop && ((part) => onDrop(wallet.id, part))} />}
      {wallet?.came.some((p) => p.left?.quote) && (
        <div className="card list">
          <button className="press" onClick={() => onProve(wallet.id)}>
            <Row picture={<Badge name="signature" />} title="Prove where it came from" note="A file for your bank, or for anyone who asks" end={<Icon name="next" />} />
          </button>
        </div>
      )}
    </>
  );
}

/** How to get a Zcash address that was never seen before. The page notices when it is there. */
const NewAddress = ({ seen }: { seen: NonNullable<Reuse> }) => (
  <div className="card list" role="status">
    <Row picture={<img className="app-icon" src={noir} alt="" />} title="Make a new address in Noir" note="Under your account name, in Zcash settings">
      <p className="aside">
        Press “Generate new shielded address”. NEAR shows where a refund would go, and right now that is the address {seen === 'door' ? 'on your door, which would tie this wallet to you' : 'you used for another wallet, which would tie the two together'}. Your balance stays the same.
      </p>
    </Row>
  </div>
);

/** What was sent to this wallet before, and what is still to come. */
function Planned({ wallet: { coming, came }, onDrop }: { wallet: Wallet; onDrop?: (part: Part) => void }) {
  if (!coming.length && !came.length) return null;
  const soon = coming.toSorted((a, b) => a.at - b.at);
  return (
    <ol className="card trip" aria-label="Sent and planned">
      {came.slice(0, 3).map((p) => (
        <li key={p.id}>
          <span>${p.usd} arrived</span>
          <Proof on="bnb" tx={p.came!} />
        </li>
      ))}
      {soon.map((p) => (
        <li key={p.id ?? p.at} data-waiting>
          <span>{p.left ? `$${p.usd} on its way` : `$${p.usd} at ${moment(p.at)}`}</span>
          {p.left ? (
            <Proof on="zcash" tx={p.left.txid} />
          ) : (
            onDrop && (
              <button className="small-button" onClick={() => onDrop(p)}>
                Cancel
              </button>
            )
          )}
        </li>
      ))}
    </ol>
  );
}

const Warning = ({ children }: { children: React.ReactNode }) => (
  <p className="card warning" role="status">
    <Icon name="alert" />
    <span>{children}</span>
  </p>
);

const SPAN = 72;

interface LeavingProps extends Pick<SendProps, 'hours' | 'parts' | 'left' | 'others' | 'onHours'> {
  /** nothing has ever happened in the wallet it goes to */
  fresh: boolean;
}

function Leaving({ hours, parts, left, others, fresh, onHours }: LeavingProps) {
  const now = Date.now();
  const end = parts.at(-1);
  const most = Math.max(1, ...parts.map((p) => p.usd), ...others.map((p) => p.usd));
  const place = (p: Part) => ({ '--x': (p.at - now) / 36e5 / SPAN, '--h': Math.sqrt(p.usd / most) }) as CSSProperties;
  const near = others.filter((p) => p.at > now && p.at < now + SPAN * 36e5);
  return (
    <div className="card leaving">
      <p className="split">
        <label htmlFor="when">Leaves</label>
        <b>{hours === 0 ? 'Now, the easiest to match' : end ? `In ${parts.length} parts, by ${moment(end.at)}` : `Over ${hours} hours`}</b>
      </p>
      <div className="when" style={{ '--at-hour': hours / SPAN } as CSSProperties}>
        {hours > 0 && near.map((p) => <i key={p.at} className="other" style={place(p)} />)}
        {hours > 0 && parts.map((p, i) => <i key={i} style={place(p)} />)}
        <input id="when" type="range" min={0} max={SPAN} step={6} value={hours} aria-valuetext={hours ? `over ${hours} hours` : 'now'} onChange={(e) => onHours(+e.target.value)} />
      </div>
      <p className="split ends" aria-hidden="true">
        <span>Now</span>
        <span>3 days</span>
      </p>
      <p className="split">
        <span>{parts.length ? parts.map((p) => `$${p.usd.toLocaleString('en-US')}`).join(' + ') : 'Round amounts only'}</span>
        {parts.length > 0 && <span>About {cash(cost(parts))} in fees</span>}
      </p>
      {fresh && <p className="aside">This wallet is new. Nothing on chain ties it to you.</p>}
      {parts.length > 0 && left >= 0.01 && <p className="aside">{cash(left)} stays behind. Odd amounts stand out.</p>}
      {parts.length > 0 && hours > 0 && near.length > 0 && <p className="aside">The grey bars go to other wallets, at least an hour away from these.</p>}
    </div>
  );
}

/** "23:10 today", "04:25 on Saturday" */
function moment(at: number) {
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === new Date(at).toDateString() ? `${time} today` : `${time} on ${when(at, at + 2 * 864e5)}`;
}
