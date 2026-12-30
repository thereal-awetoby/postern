import type { EIP1193Provider } from 'viem';
import binance from '../wallets/binance.svg';
import bitget from '../wallets/bitget.svg';
import metamask from '../wallets/metamask.svg';
import noir from '../wallets/noir.png';
import okx from '../wallets/okx.svg';
import rabby from '../wallets/rabby.svg';
import safepal from '../wallets/safepal.svg';
import tokenpocket from '../wallets/tokenpocket.svg';
import trust from '../wallets/trust.svg';

/** A wallet people know by its logo. */
export interface Brand {
  /** how it names itself to a page (EIP-6963), if it does */
  id: string;
  name: string;
  logo: string;
  /** what it sets on window.ethereum when it does not name itself */
  flags: string[];
  /** where to get it for a computer */
  get: string;
  /** Opens a page in the wallet's own browser on a phone. SafePal has no link for that. */
  opens?: (page: string) => string;
}

const NOIR = 'com.zknoir';
const code = encodeURIComponent;

/** Almost every wallet also says it is MetaMask, so the flags are read from the end of this list. */
export const brands: Brand[] = [
  { id: 'io.metamask', name: 'MetaMask', logo: metamask, flags: ['isMetaMask'], get: 'https://metamask.io/download', opens: (page) => `https://link.metamask.io/dapp/${page.replace('https://', '')}` },
  { id: 'io.rabby', name: 'Rabby', logo: rabby, flags: ['isRabby'], get: 'https://rabby.io', opens: (page) => `https://go.rabby.io/mobile/?_cmd=open-dapp&dapp=${code(page)}` },
  { id: 'com.trustwallet.app', name: 'Trust', logo: trust, flags: ['isTrust', 'isTrustWallet'], get: 'https://trustwallet.com/browser-extension', opens: (page) => `https://link.trustwallet.com/open_url?coin_id=20000714&url=${code(page)}` },
  { id: 'com.binance.wallet', name: 'Binance', logo: binance, flags: ['isBinance'], get: 'https://chromewebstore.google.com/detail/cadiboklkpojfamcoggejbbdjcoiljjk', opens: binanceLink },
  { id: 'com.okex.wallet', name: 'OKX', logo: okx, flags: ['isOkxWallet', 'isOKExWallet'], get: 'https://web3.okx.com/download', opens: (page) => `https://web3.okx.com/download?deeplink=${code(`okx://wallet/dapp/url?dappUrl=${code(page)}`)}` },
  { id: 'com.bitget.web3', name: 'Bitget', logo: bitget, flags: ['isBitKeep'], get: 'https://web3.bitget.com/en/wallet-download', opens: (page) => `https://bkcode.vip?action=dapp&url=${code(page)}` },
  { id: 'pro.tokenpocket', name: 'TokenPocket', logo: tokenpocket, flags: ['isTokenPocket'], get: 'https://extension.tokenpocket.pro', opens: (page) => `tpdapp://open?params=${code(JSON.stringify({ url: page, chain: 'BSC', source: 'Postern' }))}` },
  { id: 'com.safepal', name: 'SafePal', logo: safepal, flags: ['isSafePal'], get: 'https://www.safepal.com/download?product=2' },
  { id: NOIR, name: 'Noir', logo: noir, flags: ['isNoirWallet'], get: 'https://chromewebstore.google.com/detail/noir-wallet/mfoghjbpfanobmnoemoepenjjcmfpmdn' },
];

/** Binance opens a page from a link to its download page, with the way there packed inside. */
function binanceLink(page: string) {
  const way = new URLSearchParams({ appId: 'yFK5FCqYprrXDiVFbhyRx7', startPagePath: btoa('/pages/browser/index'), startPageQuery: btoa(`url=${page}&defaultChainId=56`) });
  return `https://app.binance.com/en/download?_dp=${code(btoa(`bnc://app.binance.com/mp/app?${way}`))}`;
}

export interface Found {
  id: string;
  name: string;
  icon?: string;
  provider: EIP1193Provider;
}

interface Announced {
  info: { rdns: string; name: string; icon: string };
  provider: EIP1193Provider;
}

export const brandOf = ({ id, name }: Pick<Found, 'id' | 'name'>) => brands.find((b) => id.startsWith(b.id) || name.startsWith(b.name));
export const isNoir = (w: Pick<Found, 'id'>) => w.id === NOIR;

/** Added to the page's address when a phone hands it over to a wallet, which was picked by then. */
export const PICKED = '?connect';

/**
 * Wallets in this browser say who they are when a page asks (EIP-6963). An old one that keeps
 * quiet is still found at window.ethereum.
 */
export function findWallets(onFound: (all: Found[]) => void) {
  const all = new Map<string, Found>();
  const tell = (one: Found) => {
    all.set(one.id, { ...one, icon: brandOf(one)?.logo ?? one.icon });
    // Noir holds the other half of the trip as well, so it comes first.
    onFound([...all.values()].sort((a, b) => +isNoir(b) - +isNoir(a)));
  };
  const heard = (e: Event) => {
    const { info, provider } = (e as CustomEvent<Announced>).detail;
    tell({ id: info.rdns, name: info.name, icon: info.icon, provider });
  };
  addEventListener('eip6963:announceProvider', heard);
  dispatchEvent(new Event('eip6963:requestProvider'));
  const old = setTimeout(() => {
    const { ethereum } = window as { ethereum?: EIP1193Provider & Record<string, unknown> };
    if (!ethereum || all.size) return;
    const brand = brands.findLast((b) => b.flags.some((flag) => ethereum[flag]));
    tell({ id: brand?.id ?? 'ethereum', name: brand?.name ?? 'Browser wallet', provider: ethereum });
  }, 400);
  return () => {
    clearTimeout(old);
    removeEventListener('eip6963:announceProvider', heard);
  };
}
