import { useEffect, useRef, useState } from 'react';
import { Badge, Row } from './Controls';
import { Icon } from './Icon';
import { brandOf, brands, findWallets, isNoir, PICKED, type Brand, type Found } from './lib/wallets';
import { useWay, Way, WithoutNym } from './Way';

/** This page, as a wallet's own browser should open it. */
const page = () => location.origin + location.pathname + PICKED;

interface Props {
  onPick: (wallet: Found, ask: boolean, onYes: () => void) => Promise<unknown>;
  /** The wallet was picked in another browser, which then opened this page in it. */
  picked: boolean;
}

/** The wallets in this browser first, then the ones people know, each by its logo. */
export function Connect({ onPick, picked }: Props) {
  const [all, setAll] = useState<Found[] | null>(null);
  const [asked, setAsked] = useState<{ id: string; yes: boolean } | null>(null);
  const way = useWay();
  const pick = async (wallet: Found) => {
    setAsked({ id: wallet.id, yes: false });
    await onPick(wallet, true, () => setAsked({ id: wallet.id, yes: true }));
    setAsked(null);
  };
  const opening = way.state === 'opening' || way.state === 'slow';
  useEffect(() => {
    const late = setTimeout(() => setAll((found) => found ?? []), 600);
    const stop = findWallets(setAll);
    return () => {
      clearTimeout(late);
      stop();
    };
  }, []);
  const again = useRef(picked);
  const only = all?.length === 1 ? all[0] : null;
  useEffect(() => {
    if (!only || !again.current) return;
    again.current = false;
    void pick(only);
  }, [only]);

  if (way.state === 'down')
    return (
      <>
        <Way />
        <p className="hint">Some networks block Nym. Another one may let it through.</p>
      </>
    );
  const phone = matchMedia('(pointer: coarse)').matches;
  const none = all?.length === 0;
  const others = brands.filter((b) => !all?.some((w) => brandOf(w) === b));
  // Noir is only for computers.
  const noir = !phone && others.find(isNoir);
  return (
    <>
      {(!!all?.length || (all && noir)) && (
        <ul className="card list" aria-label="Wallets">
          {all.map((w) => (
            <li key={w.id}>
              <button className="press" disabled={asked !== null} onClick={() => pick(w)}>
                <Row
                  picture={w.icon ? <img className="app-icon" src={w.icon} alt="" /> : <Badge name="wallet" />}
                  title={w.name}
                  note={asked?.id === w.id ? <em>{!asked.yes ? 'Say yes in the wallet' : opening ? way.word : 'Reading BNB testnet'}</em> : isNoir(w) ? 'Holds your ZEC too' : 'In this browser'}
                  end={<Icon name="next" />}
                />
              </button>
            </li>
          ))}
          {noir && (
            <li>
              <Row
                picture={<img className="app-icon" src={noir.logo} alt="" />}
                title="Noir Wallet"
                note="Holds BNB and shielded ZEC"
                end={
                  <a className="small-button" href={noir.get} target="_blank" rel="noreferrer">
                    Get it
                  </a>
                }
              />
            </li>
          )}
        </ul>
      )}
      {all && (!phone || none) && <Known phone={phone} brands={others.filter((b) => !isNoir(b))} />}
      {way.state === 'slow' && (
        <ul className="card list">
          <WithoutNym />
        </ul>
      )}
      {!(phone && none) && (
        <p className="hint">
          {none
            ? 'There is no wallet in this browser yet. Get one, then load this page again.'
            : way.state === 'slow'
              ? 'This takes longer than usual. Some networks block Nym.'
              : opening
                ? 'Nym hides your IP address from everyone this page asks. Finding a way through it can take half a minute.'
                : 'This runs on the BNB and Zcash test networks. No real money moves.'}
        </p>
      )}
    </>
  );
}

/** Wallets that are not in this browser. A phone opens the page in them, and a computer can get them. */
function Known({ phone, brands }: { phone: boolean; brands: Brand[] }) {
  const [tried, setTried] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => navigator.clipboard.writeText(page()).then(() => setCopied(true)).catch(() => setCopied(false));
  const open = ({ name, opens }: Brand) => {
    setTried(name);
    setCopied(null);
    if (!opens) void copy();
  };
  return (
    <>
      <div className="card brands">
        <p>{phone ? 'Open this page in your wallet' : 'More wallets'}</p>
        <ul>
          {brands.map((b) => {
            const face = (
              <>
                <img src={b.logo} alt="" />
                {b.name}
              </>
            );
            return (
              <li key={b.id}>
                {!phone ? (
                  <a href={b.get} target="_blank" rel="noreferrer" aria-label={`Get ${b.name}`}>
                    {face}
                  </a>
                ) : b.opens ? (
                  <a href={b.opens(page())} rel="noreferrer" onClick={() => open(b)}>
                    {face}
                  </a>
                ) : (
                  <button onClick={() => open(b)}>{face}</button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {phone && (
        <p className="hint" role="status">
          {copied
            ? `Link copied. Paste it in ${tried ? `${tried}’s` : 'your wallet’s'} own browser.`
            : tried
              ? `Did ${tried} not open? Copy the link and paste it in its own browser.`
              : 'Any other wallet works too. Copy the link and open it in there.'}
          {!copied && (
            <button className="small-button" onClick={copy}>
              {copied === false ? 'Not allowed here' : 'Copy link'}
            </button>
          )}
        </p>
      )}
    </>
  );
}
