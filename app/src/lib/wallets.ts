import type { EIP1193Provider } from 'viem';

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

/**
 * Wallets in this browser say who they are when a page asks (EIP-6963). An old one that keeps
 * quiet is still found at window.ethereum.
 */
export function findWallets(onFound: (all: Found[]) => void) {
  const all = new Map<string, Found>();
  const tell = (one: Found) => {
    all.set(one.id, one);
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
    const { ethereum } = window as { ethereum?: EIP1193Provider };
    if (ethereum && !all.size) tell({ id: 'ethereum', name: 'Browser wallet', provider: ethereum });
  }, 400);
  return () => {
    clearTimeout(old);
    removeEventListener('eip6963:announceProvider', heard);
  };
}

export const isNoir = (w: Pick<Found, 'id'>) => w.id === 'com.zknoir';
