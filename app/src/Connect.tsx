import { useEffect, useState } from 'react';
import { Badge, Row } from './Controls';
import { Icon } from './Icon';
import { findWallets, isNoir, type Found } from './lib/wallets';
import { useWay, Way, WithoutNym } from './Way';

/** What to do when there is no wallet in this browser. On a phone, a wallet opens the page in its own. */
const elsewhere = () => {
  const here = location.href.replace(/^https?:\/\//, '');
  return matchMedia('(pointer: coarse)').matches
    ? [
        { name: 'MetaMask', note: 'Opens this page in its own browser', word: 'Open', link: `https://link.metamask.io/dapp/${here}` },
        { name: 'Trust Wallet', note: 'Opens this page in its own browser', word: 'Open', link: `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(location.href)}` },
      ]
    : [
        { name: 'Noir Wallet', note: 'Holds BNB and shielded ZEC', word: 'Get it', link: 'https://chromewebstore.google.com/detail/noir-wallet/mfoghjbpfanobmnoemoepenjjcmfpmdn' },
        { name: 'MetaMask', note: 'Holds BNB', word: 'Get it', link: 'https://metamask.io/download' },
      ];
};

/** The wallets in this browser. */
export function Connect({ onPick }: { onPick: (wallet: Found, ask: boolean, onYes: () => void) => Promise<unknown> }) {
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

  if (way.state === 'down')
    return (
      <>
        <Way />
        <p className="hint">Some networks block Nym. Another one may let it through.</p>
      </>
    );
  return (
    <>
      <ul className="card list" aria-label="Wallets">
        {all?.map((w) => (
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
        {all?.length === 0 &&
          elsewhere().map(({ name, note, word, link }) => (
            <li key={name}>
              <Row
                picture={<Badge name="wallet" />}
                title={name}
                note={note}
                end={
                  <a className="small-button" href={link} target="_blank" rel="noreferrer">
                    {word}
                  </a>
                }
              />
            </li>
          ))}
      </ul>
      {way.state === 'slow' && (
        <ul className="card list">
          <WithoutNym />
        </ul>
      )}
      <p className="hint">
        {all?.length === 0
          ? 'There is no wallet in this browser yet.'
          : way.state === 'slow'
            ? 'This takes longer than usual. Some networks block Nym.'
            : opening
              ? 'Nym hides your IP address from everyone this page asks. Finding a way through it can take half a minute.'
              : 'This runs on the BNB and Zcash test networks. No real money moves.'}
      </p>
    </>
  );
}
