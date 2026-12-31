import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { formatUnits } from 'viem';
import { Badge, Proof as Link, Row } from './Controls';
import { Icon } from './Icon';
import { contracts, DESK, prepare } from './lib/network';
import { askChain, type Facts } from './lib/proven';
import { newestText } from './lib/record';
import { DIRECT, goDirect, known as road, useRoads } from './lib/roads';
import { connect } from './lib/testnet';
import { dollars, short } from './money';
import { Mark } from './Outside';
import { covered, madeAt, read, signersOf, type Proof } from './proof';
import { Token } from './Token';
import './styles.css';

const cash = (usd: number) => `$${dollars(usd)}`;
const day = (at: number) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const arrived = (units: string) => Number(formatUnits(BigInt(units), 18));
const several = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

interface Checked {
  proof: Proof;
  signers: { known: boolean; wallet: boolean };
  facts?: Facts;
}

/** One thing that has to be true. `good` is missing while BNB Chain is still being asked. */
const Point = ({ good, title, note }: { good?: boolean; title: string; note: ReactNode }) => (
  <li>
    <Row picture={<Badge name={good === undefined ? 'history' : good ? 'check' : 'alert'} />} title={title} note={note} end={<b data-good={good}>{good === undefined ? 'Asking' : good ? 'True' : 'Not true'}</b>} />
  </li>
);

/** The test desk makes a whole trip every day, and leaves the proof of it on the chain. */
async function ours() {
  const { postern, walker } = await contracts();
  return walker ? newestText(connect(undefined, road.fetch), postern, walker) : null;
}
/** The landing page has a link to that one. */
const showOurs = location.search === '?ours';
const SILENT = 'BNB Chain did not answer. Try again in a minute.';

/** Tells the person who got a proof whether to believe it. */
function CheckProof() {
  const [checked, setChecked] = useState<Checked | null>(null);
  const [wrong, setWrong] = useState('');
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(showOurs);
  const { known, apart } = useRoads();
  // Some networks block Nym. Whoever is in one can still find out whether a proof is true.
  const blocked = !DIRECT && [known, apart].some((r) => r.state === 'slow' || r.state === 'down') && (reading || wrong === SILENT || !!(checked && !checked.facts));

  /** Only the last question counts. */
  const asked = useRef(0);
  const ask = async (proof: Proof) => {
    const mine = ++asked.current;
    const facts = await askChain(proof).catch(() => null);
    if (mine !== asked.current) return;
    if (facts) setChecked((c) => c && { ...c, facts });
    else setWrong(SILENT);
  };
  const take = async (text: string) => {
    setWrong('');
    setChecked(null);
    const proof = read(text);
    if (!proof) return setWrong('That is not a proof from Postern, or a part of it is missing.');
    setChecked({ proof, signers: await signersOf(proof) });
    await ask(proof);
  };
  const again = () => {
    setWrong('');
    void (checked ? ask(checked.proof) : fetchOurs());
  };
  const fetchOurs = async () => {
    setWrong('');
    setReading(true);
    const mine = ++asked.current;
    const text = await ours().catch(() => undefined);
    if (mine !== asked.current) return;
    setReading(false);
    if (text) void take(text);
    else setWrong(text === null ? 'Our test wallet has not made a trip yet. Look again in half an hour.' : SILENT);
  };

  useEffect(() => {
    if (showOurs) void fetchOurs();
    const dropped = (e: DragEvent) => {
      e.preventDefault();
      setOver(e.type === 'dragover');
      if (e.type === 'drop') void e.dataTransfer?.files[0]?.text().then(take);
    };
    const pasted = (e: ClipboardEvent) => void take(e.clipboardData?.getData('text') ?? '');
    const drags = ['dragover', 'dragleave', 'drop'] as const;
    for (const type of drags) addEventListener(type, dropped);
    addEventListener('paste', pasted);
    return () => {
      for (const type of drags) removeEventListener(type, dropped);
      removeEventListener('paste', pasted);
    };
  }, []);

  return (
    <main className="report" data-over={over || undefined}>
      <header>
        <svg className="tile" viewBox="0 0 42 42" aria-hidden="true">
          <Mark />
        </svg>
        <strong>Postern</strong>
        <a className="round" href="./" aria-label="Back to Postern">
          <Icon name="close" />
        </a>
      </header>
      <h1>Check a proof</h1>
      <p>Someone gave you a file from Postern, to show you where the money in one of their wallets came from. This page reads the file in your browser and asks BNB Chain whether it is true.</p>
      <div className="report-run">
        <label className="button gold">
          Choose the file
          <input className="sr" type="file" accept=".json,application/json" onChange={(e) => void e.target.files?.[0]?.text().then(take)} />
        </label>
        <button className="button" onClick={() => navigator.clipboard?.readText?.().then(take, () => setWrong('Your browser did not let the page read that. Press Ctrl or ⌘ and V instead.'))}>
          Paste it
        </button>
      </div>
      <p className="report-ours">
        No file at hand? Our test wallet makes a trip every day, and shows both ends of it.
        <button className="small-button" disabled={reading} onClick={fetchOurs}>
          {reading ? 'Reading it from BNB Chain' : 'Check that one'}
        </button>
      </p>
      {wrong && !(blocked && wrong === SILENT) && (
        <div className="report-wrong" role="alert">
          <p>{wrong}</p>
          {wrong === SILENT && (
            <button className="small-button" onClick={again}>
              Try again
            </button>
          )}
        </div>
      )}
      {blocked && (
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
                    again();
                  }}
                >
                  Go on without
                </button>
              }
            />
          </li>
        </ul>
      )}
      {checked && <Result {...checked} />}
    </main>
  );
}

const Links = ({ bnb, zcash }: { bnb: string; zcash?: string }) => (
  <p className="links">
    <Link on="bnb" tx={bnb} />
    {zcash && <Link on="zcash" tx={zcash} />}
  </p>
);

function Result({ proof, signers, facts }: Checked) {
  const { reader, made, known, wallet, ins, outs } = proof;
  const went = facts?.ins.every(Boolean);
  const signed = facts?.outs.every((o) => o.signed);
  const paid = facts?.outs.every((o) => o.paid);
  const enough = covered(proof);
  const all = facts && signers.known && went && signed && paid && enough;
  return (
    <>
      <section>
        <h2>
          For {reader}
          {facts ? <b data-good={all}>{all ? 'It is true' : 'Do not rely on it'}</b> : <b>Asking BNB Chain</b>}
        </h2>
        <p>
          Made on {day(made)}. It says that {short(known)} and {short(wallet)} belong to one person, and that the money went from the first to the second through Zcash.
        </p>
        <ul className="card list">
          <Point good={signers.known} title={`${short(known)} signed this`} note="The address that people pay" />
          {proof.signed.wallet ? (
            <Point good={signers.wallet} title={`${short(wallet)} signed this`} note="The wallet the money came back to" />
          ) : (
            <li>
              <Row picture={<Badge name="signature" />} title={`${short(wallet)} has not signed`} note="Ask for that if you need to be sure the wallet is theirs too." />
            </li>
          )}
          <Point good={went} title={`${cash(ins.reduce((n, m) => n + m.usd, 0))} went into Zcash`} note={`Postern’s contract moved it from ${short(known)}, in ${several(ins.length, 'transaction')}`} />
          <Point good={signed && paid} title={`${cash(outs.reduce((n, o) => n + arrived(o.quote.quote.amountOut), 0))} came back`} note={signed === false ? 'Not all of it was signed for this wallet' : `The test desk signed ${several(outs.length, 'payout')} to ${short(wallet)} in NEAR’s place, and the money arrived`} />
          <Point good={enough} title="Enough went in before each payout" note="Counted in ZEC, so the price does not matter" />
        </ul>
      </section>
      <section>
        <h2>Into Zcash</h2>
        <ul className="card list">
          {ins.map((m, i) => (
            <li key={m.tx}>
              <Row picture={<Token name={m.token === 'USDC' ? 'USDC' : 'USDT'} mark={facts?.ins[i] === false ? 'alert' : 'BNB'} />} title={`${m.usd.toLocaleString('en-US')} ${m.token} for ${m.zec} ZEC`} note={day(m.at)} />
              <Links bnb={m.tx} zcash={m.zcash} />
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Back from Zcash</h2>
        <ul className="card list">
          {outs.map((o, i) => (
            <li key={o.tx}>
              <Row
                picture={<Token name={o.token === 'USDC' ? 'USDC' : 'USDT'} mark={facts && !(facts.outs[i].signed && facts.outs[i].paid) ? 'alert' : 'BNB'} />}
                title={`${arrived(o.quote.quote.amountOut).toLocaleString('en-US')} ${o.token} for ${o.quote.quote.amountInFormatted} ZEC`}
                note={day(madeAt(o))}
              />
              <Links bnb={o.tx} zcash={o.zcash} />
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>What it does not show</h2>
        <p>Anyone can look at the Zcash transactions, but not at the amounts and addresses in them. So this shows that enough money went in before each payout, and not that it was the same money. If this person has other wallets, the file does not mention them.</p>
      </section>
    </>
  );
}

if (DESK) prepare();
createRoot(document.getElementById('root')!).render(<CheckProof />);
