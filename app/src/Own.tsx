import { useEffect } from 'react';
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

/** With more coins than this, the smallest ones share the last line. */
const LINES = 6;

/** Reads a real address from BNB Chain and shows what it gives away. */
export function Own({ look, onLook, account, onAccount }: Props) {
  const way = useWay();
  const holds = look.at === 'read' ? look.found.holds : [];
  const top = holds.slice(0, holds.length > LINES ? LINES - 1 : LINES);
  const rest = holds.slice(top.length);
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
  // Whoever gets Nym to try again does not have to ask again.
  const again = look.at === 'failed' && known.state === 'opening';
  useEffect(() => {
    if (look.at === 'failed' && again) void read(look.address);
  }, [again]);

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
      {look.at === 'failed' && way.state !== 'down' && (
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
            {top.map((h) => (
              <li key={h.name}>
                <Row picture={<Token logo={h.logo} />} title={h.name} note={h.amount.toLocaleString('en-US', { maximumFractionDigits: h.usd > h.amount * 10 ? 4 : 2 })} end={<b>${dollars(h.usd)}</b>} />
              </li>
            ))}
            {rest.length > 0 && (
              <li>
                <Row picture={<Badge name="coins" />} title={`${rest.length} more`} note={rest.map((h) => h.name).join(', ')} end={<b>${dollars(rest.reduce((sum, h) => sum + h.usd, 0))}</b>} />
              </li>
            )}
            <li>
              <Row picture={<Badge name="history" />} title={`${look.found.sent.toLocaleString('en-US')} transactions`} note="Every one open to read" />
            </li>
          </ul>
        </div>
      )}
    </>
  );
}
