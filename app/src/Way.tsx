import { Badge, Row } from './Controls';
import { DIRECT, useRoads } from './lib/roads';

/** How this page reaches the outside, in a few words. */
export function useWay() {
  const { known } = useRoads();
  if (DIRECT) return { state: 'direct', word: 'Without Nym' };
  if (known.state === 'down') return { state: 'down', word: 'Nym is down' };
  if (known.state === 'open') return { state: 'open', word: 'Hidden by Nym' };
  return { state: known.state === 'slow' ? 'slow' : 'opening', word: 'Connecting through Nym' };
}

/** The way out for someone whose network blocks Nym. It says what that costs. */
export const WithoutNym = () => (
  <li>
    <Row
      picture={<Badge name="eye" />}
      title="Go on without Nym"
      note="Others will see your IP address"
      end={
        <a className="small-button" href="direct.html">
          Go on
        </a>
      }
    />
  </li>
);

/** What the nodes and NEAR get to see instead of the visitor, and what to do when Nym cannot be reached. */
export function Way() {
  const { known, apart } = useRoads();
  const { state, word } = useWay();
  return (
    <ul className="card list" aria-label="How this page connects">
      {state === 'direct' && (
        <li>
          <Row
            picture={<Badge name="alert" />}
            title={word}
            note="Others see your IP address"
            end={
              <a className="small-button gold" href="app.html">
                Use Nym
              </a>
            }
          />
        </li>
      )}
      {state === 'down' && (
        <li>
          <Row
            picture={<Badge name="alert" />}
            title="Nym can’t be reached"
            note="Nothing is sent without it"
            end={
              <button className="small-button gold" onClick={() => known.retry()}>
                Try again
              </button>
            }
          />
        </li>
      )}
      {(state === 'open' || state === 'opening' || state === 'slow') && (
        <li>
          <Row
            picture={<Badge name="mix" />}
            title={word}
            note={state === 'open' ? 'What nodes and NEAR see' : state === 'slow' ? 'It takes longer than usual' : 'This can take half a minute'}
            end={
              <a className="small-button" href="report.html">
                Report
              </a>
            }
          />
          {state === 'open' && (
            <ol className="trip" data-apart aria-label="What nodes and NEAR see">
              <li>
                <span>For your known address</span>
                <b>{known.exit || 'Checking'}</b>
              </li>
              {apart.state !== 'closed' && (
                <li>
                  <span>For your other wallets</span>
                  <b>{apart.exit || (apart.state === 'down' ? 'Nym is down' : 'Checking')}</b>
                </li>
              )}
            </ol>
          )}
        </li>
      )}
      {(state === 'down' || state === 'slow') && <WithoutNym />}
    </ul>
  );
}
