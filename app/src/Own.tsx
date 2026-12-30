import { isAddress } from 'viem';
import { Badge, Row } from './Controls';
import { Figure } from './Figure';
import type { Exposed } from './lib/bnb';
import { DIRECT, known } from './lib/roads';
import { dollars, short } from './money';
import { Paste } from './Paste';
import { Token } from './Token';
import { useWay, Way } from './Way';

export type Look = { at: 'start' } | { at: 'reading' | 'failed'; address: string } | { at: 'read'; found: Exposed };

interface Props {
  look: Look;
  onLook: (look: Look) => void;
  /** the wallet in use, if one is */
  account?: { name: string; icon?: string; address: string; live: boolean };
  /** Lets go of the wallet, or goes on from the tour to a real one. */
  onAccount: () => void;
}

/** Reads a real address from BNB Chain and shows what it gives away. */
export function Own({ look, onLook, account, onAccount }: Props) {
  const way = useWay();
  const read = async (address: string) => {
    if (!isAddress(address)) return;
    onLook({ at: 'reading', address });
    try {
      const { lookUp } = await import('./lib/bnb');
      onLook({ at: 'read', found: await lookUp(address) });
    } catch {
      onLook({ at: 'failed', address });
    }
  };

  return (
    <>
      {account && (
        <div className="card list">
          <Row
            picture={account.icon ? <img className="app-icon" src={account.icon} alt="" /> : <Badge name="wallet" />}
            title={account.name}
            note={account.live ? short(account.address) : 'Made-up money'}
            end={
              <button className={account.live ? 'small-button' : 'small-button gold'} onClick={onAccount}>
                {account.live ? 'Disconnect' : 'Connect yours'}
              </button>
            }
          />
        </div>
      )}
      {(DIRECT || known.state !== 'closed') && <Way />}
      <div className="card">
        <Paste
          label="A BNB address"
          hint="Any BNB address"
          fault={(text) => (text.length >= 42 && !isAddress(text) ? 'That is not a BNB address.' : null)}
          whole={(text) => isAddress(text)}
          onDone={read}
        />
      </div>
      {look.at === 'start' && <p className="hint">See what your own address gives away. This reads BNB Chain, and nothing is stored.</p>}
      {look.at === 'reading' && <p className="hint">{way.state === 'opening' || way.state === 'slow' ? 'Connecting through Nym first. That can take half a minute.' : `Reading ${short(look.address)} from BNB Chain`}</p>}
      {look.at === 'failed' && (
        <p className="hint">
          BNB Chain did not answer.
          <button className="small-button" onClick={() => read(look.address)}>
            Try again
          </button>
        </p>
      )}
      {look.at === 'read' && (
        <div className="card found">
          <p className="label">Anyone can see</p>
          <Figure value={look.found.total} />
          <ul className="list">
            {look.found.holds.map((h) => (
              <li key={h.token}>
                <Row
                  picture={<Token name={h.token} />}
                  title={h.token}
                  note={h.amount.toLocaleString('en-US', { maximumFractionDigits: h.token === 'BNB' ? 4 : 2 })}
                  end={<b>${dollars(h.usd)}</b>}
                />
              </li>
            ))}
            <li>
              <Row picture={<Badge name="history" />} title={`${look.found.sent.toLocaleString('en-US')} transactions`} note="Every one open to read" />
            </li>
          </ul>
        </div>
      )}
    </>
  );
}
