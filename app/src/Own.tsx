import { isAddress } from 'viem';
import { Badge, Row } from './Controls';
import { Figure } from './Figure';
import type { Exposed } from './lib/bnb';
import { dollars, short } from './money';
import { Paste } from './Paste';
import { Token } from './Token';

export type Look = { at: 'start' } | { at: 'reading' | 'failed'; address: string } | { at: 'read'; found: Exposed };

/** Reads a real address from BNB Chain and shows what it gives away. */
export function Own({ look, onLook }: { look: Look; onLook: (look: Look) => void }) {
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
      {look.at === 'reading' && <p className="hint">Reading {short(look.address)} from BNB Chain</p>}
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
