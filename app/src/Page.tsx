import { Badge, Row } from './Controls';
import { Icon } from './Icon';
import { DIRECT, goDirect } from './lib/roads';
import { Mark } from './Outside';

/** The top of the pages that stand on their own. */
export const Top = ({ back = './' }: { back?: string }) => (
  <header>
    <svg className="tile" viewBox="0 0 42 42" aria-hidden="true">
      <Mark />
    </svg>
    <strong>Postern</strong>
    <a className="round" href={back} aria-label="Back to Postern">
      <Icon name="close" />
    </a>
  </header>
);

/** Some networks block Nym. Whoever is in one can still find out what is true. */
export const isBlocked = (...roads: { state: string }[]) => !DIRECT && roads.some((r) => r.state === 'slow' || r.state === 'down');

export const WithoutNym = ({ onGo }: { onGo: () => void }) => (
  <ul className="card list report-wrong">
    <li>
      <Row
        picture={<Badge name="alert" />}
        title="Nym can’t be reached from here"
        note="Without it, the nodes that are asked see your IP address."
        end={
          <button
            className="small-button gold"
            onClick={() => {
              goDirect();
              onGo();
            }}
          >
            Go on without
          </button>
        }
      />
    </li>
  </ul>
);
