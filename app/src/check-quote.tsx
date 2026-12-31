import { useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge, Row } from './Controls';
import { Icon, type IconName } from './Icon';
import { DESK, prepare } from './lib/network';
import { useRoads } from './lib/roads';
import { isBlocked, Top, WithoutNym } from './Page';
import './styles.css';
import { useLiveQuote } from './useLiveQuote';

const Point = ({ name, good, title, note }: { name: IconName; good: boolean; title: string; note: ReactNode }) => (
  <li>
    <Row picture={<Badge name={good ? name : 'alert'} />} title={title} note={note} end={<b data-good={good}>{good ? 'True' : 'Not true'}</b>} />
  </li>
);

/** Shows the contract check a real quote from NEAR, to anyone. It takes no wallet. */
function CheckQuote() {
  const { state, quote, ask } = useLiveQuote();
  const { known } = useRoads();
  const blocked = isBlocked(known) && !!state;
  useEffect(() => void ask(), []);

  return (
    <main className="report">
      <Top />
      <h1>Check a quote</h1>
      <p>Postern only moves money into a swap that NEAR signed, and its contract checks that signature every time. Here it does so with a real quote. You need no wallet for it.</p>
      <div className="report-run">
        <button className="button gold" disabled={state === 'asking'} onClick={ask}>
          {state === 'asking' ? 'Asking NEAR for one' : 'Get another quote'}
        </button>
      </div>
      {blocked && <WithoutNym onGo={ask} />}
      {state === 'failed' && !blocked && (
        <div className="report-wrong" role="alert">
          <p>NEAR or BNB Chain did not answer. Try again in a minute.</p>
        </div>
      )}
      {quote && (
        <>
          <section>
            <h2>
              A quote from NEAR
              <b data-good={quote.real && !quote.changed}>{quote.real && !quote.changed ? 'It is real' : 'Do not rely on it'}</b>
            </h2>
            <p>
              ${quote.dollars} in USDT on BNB Chain for {quote.zec} ZEC, from the live service a moment ago. Nobody pays it, so it runs out.
            </p>
            <ul className="card list">
              <Point name="signature" good={quote.real} title="NEAR signed it" note="The contract wrote the quote out again by itself, and the signature fits" />
              <Point name="shield" good={!quote.changed} title="With one digit changed, it is refused" note="So nobody can change the amount, or where the money goes" />
              {quote.confidential && <Point name="hidden" good title="The swap would be confidential" note="NEAR shows ordinary ones to anyone. This one would not be on that list." />}
            </ul>
          </section>
          <section>
            <h2>What it does not show</h2>
            <p>
              No money moves here. {quote.confidential && 'That the swap is confidential is what NEAR answered, and not part of what it signs. '}
              The app itself runs on a test network, where our own small server signs in NEAR’s place. This is the same contract with NEAR’s real key in it.
            </p>
            <a className="small-button" href={`https://testnet.bscscan.com/address/${quote.contract}`} target="_blank" rel="noreferrer">
              See the contract
              <Icon name="send" />
            </a>
          </section>
        </>
      )}
    </main>
  );
}

if (DESK) prepare();
createRoot(document.getElementById('root')!).render(<CheckQuote />);
