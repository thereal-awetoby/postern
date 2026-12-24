import { isAddress } from 'viem';
import type { Exposed } from './lib/bnb';
import { dollars, short } from './money';
import { Paste } from './Paste';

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
    <div className="pane own">
      <h2>See what your own address gives away</h2>
      <div className="line-in">
        <Paste
          label="A BNB address"
          hint="Paste a BNB address"
          fault={(text) => (text.length >= 42 && !isAddress(text) ? 'That is not a BNB address.' : null)}
          whole={(text) => isAddress(text)}
          onDone={read}
        />
      </div>
      {look.at === 'reading' && <p className="quiet">Reading {short(look.address)} from BNB Chain</p>}
      {look.at === 'failed' && (
        <p>
          BNB Chain did not answer.{' '}
          <button className="text" onClick={() => read(look.address)}>
            Try again
          </button>
        </p>
      )}
      {look.at === 'read' && (
        <ul className="rows">
          {look.found.holds.map((h) => (
            <li key={h.token}>
              <span>
                {h.amount.toLocaleString('en-US', { maximumFractionDigits: h.token === 'BNB' ? 4 : 2 })} {h.token}
              </span>
              <span className="end quiet">${dollars(h.usd)}</span>
            </li>
          ))}
          <li>
            <span>Transactions sent</span>
            <span className="end quiet">{look.found.sent.toLocaleString('en-US')}, all of them open to read</span>
          </li>
        </ul>
      )}
    </div>
  );
}
