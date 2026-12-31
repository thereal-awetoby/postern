import { useState } from 'react';
import type { Book, Rules } from './book';
import { faultOfZcash } from './check';
import { Badge, Pick, Row, Switch } from './Controls';
import { Icon } from './Icon';
import { DESK } from './lib/network';
import { round, short } from './money';
import { Paste } from './Paste';
import type { Source } from './source';
import { Token } from './Token';
import { useLiveQuote } from './useLiveQuote';
import { shielded } from './zcash.ts';

interface Props {
  book: Book;
  rules: Rules;
  /** set when a real wallet has to sign what is on this page */
  signing: Source['signing'];
  onSign: () => void;
  onDoor: (change: Partial<Rules>) => void;
}

const step = (perDay: number) => (perDay < 1000 ? 100 : 500);

export function DoorRules({ book, rules, signing, onSign, onDoor }: Props) {
  const [moving, setMoving] = useState(false);
  const [trimmed, setTrimmed] = useState(false);
  const { open, perDay, cost, auto, to } = rules;
  const busy = !!signing?.task;
  const noir = signing?.noir;
  const asking = moving || !to;
  const least = step(perDay - 1);

  const zcash = (
    <li>
      <Row
        picture={<Token name="ZEC" mark="shield" />}
        title="Becomes ZEC in"
        note={to ? short(to) : 'A Zcash wallet only you hold'}
        end={
          (to || noir) && (
            <>
              {asking && noir && (
                <button className="small-button gold" onClick={() => (setMoving(false), noir())}>
                  Use Noir
                </button>
              )}
              {to && (
                <button className="small-button" onClick={() => setMoving(!moving)}>
                  {moving ? 'Cancel' : 'Change'}
                </button>
              )}
            </>
          )
        }
      >
        {asking && (
          <Paste
            label={to ? 'Another Zcash address' : 'Your Zcash address'}
            hint={signing ? 'Its utest1 address' : 'A Zcash address you use nowhere else'}
            fault={(text) => faultOfZcash(text, book, !!signing)}
            whole={(text) => shielded(text) !== null}
            onDone={(text) => {
              const kept = shielded(text)!;
              onDoor({ to: kept.address });
              setTrimmed(kept.trimmed);
              setMoving(false);
            }}
          />
        )}
        {trimmed && !asking && <p className="aside">Other addresses were bundled in with that one. They are left out, so nobody can look them up.</p>}
      </Row>
    </li>
  );

  return (
    <fieldset disabled={busy}>
      <ul className="card list">
        {signing && !open ? (
          zcash
        ) : (
          <li>
            <Row
              picture={<Badge name="door" />}
              title="Door"
              note={open ? 'Open, money goes through' : 'Shut, money stays on show'}
              end={<Switch label="Door open" on={open} onChange={(open) => onDoor({ open })} />}
            />
          </li>
        )}
        <li>
          <Row
            picture={<Badge name="gauge" />}
            title="Daily limit"
            note={`$${round(book.used)} used today`}
            end={
              <span className="stepper">
                <button aria-label={`Lower the limit by $${least}`} disabled={perDay <= least} onClick={() => onDoor({ perDay: perDay - least })}>
                  <Icon name="minus" />
                </button>
                <output>${perDay.toLocaleString('en-US')}</output>
                <button aria-label={`Raise the limit by $${step(perDay)}`} onClick={() => onDoor({ perDay: perDay + step(perDay) })}>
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
            end={<Pick label="Most a swap may cost" value={cost} options={[1, 2, 3].map((n) => ({ value: n, name: `${n}%` }))} onChange={(cost) => onDoor({ cost })} />}
          />
        </li>
        <li>
          <Row
            picture={<Badge name="right" />}
            title="Moves"
            end={
              <Pick
                label="When money goes through"
                value={auto}
                options={[
                  { value: true, name: 'By itself' },
                  { value: false, name: 'By hand' },
                ]}
                onChange={(auto) => onDoor({ auto })}
              />
            }
          />
        </li>
        {signing && !open ? null : zcash}
        {DESK && open && (
          <li>
            <Signer test={!!signing} />
          </li>
        )}
      </ul>
      {signing && (!open || signing.changed) && (
        <button className="button gold sign" disabled={!to} data-busy={busy || undefined} style={{ '--done': busy ? Math.min(1, (signing.task!.at + 0.5) / signing.task!.of) : 0 } as React.CSSProperties} onClick={onSign}>
          <span>{signing.task?.word ?? (open ? 'Save these rules' : 'Open the door')}</span>
        </button>
      )}
      <p className="hint">Anyone can read these limits. Only you can change them.</p>
    </fieldset>
  );
}

/** Whose quotes the door takes, and a way to see the contract check a real one. */
function Signer({ test }: { test: boolean }) {
  const { state, quote, ask } = useLiveQuote();
  return (
    <>
      <Row
        picture={<Badge name="signature" />}
        title="Quotes signed by"
        note={test ? 'Our test desk, in place of NEAR' : 'NEAR, and nobody else'}
        end={
          <button className="small-button" disabled={state === 'asking'} onClick={ask}>
            {state === 'asking' ? 'Asking' : quote ? 'Again' : 'Try NEAR'}
          </button>
        }
      />
      {quote && (
        <ol className="trip" aria-label="What the contract said">
          <li>
            <span>
              A {quote.confidential ? 'confidential' : 'live'} quote from NEAR, ${quote.dollars} for {quote.zec} ZEC
            </span>
            <b>{quote.real ? 'Accepted' : 'Refused'}</b>
          </li>
          <li data-no>
            <span>The same quote with one digit changed</span>
            <b>{quote.changed ? 'Accepted' : 'Refused'}</b>
          </li>
        </ol>
      )}
      {quote && <p className="aside">Checked just now by the contract on BNB testnet. Nothing was paid.</p>}
      {state === 'failed' && <p className="aside">NEAR did not answer. Try again in a moment.</p>}
    </>
  );
}
