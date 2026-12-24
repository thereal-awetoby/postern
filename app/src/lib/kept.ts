import type { Book } from '../book';

/** What only this browser knows: the owner's other wallets, and what is on its way to them. */
export type Kept = Pick<Book, 'wallets' | 'route' | 'waiting'>;

const NONE: Kept = { wallets: [], route: 'stay', waiting: 0 };
const key = (owner: string) => `postern ${owner.toLowerCase()}`;

export function load(owner: string): Kept {
  try {
    return { ...NONE, ...JSON.parse(localStorage.getItem(key(owner)) ?? '{}') };
  } catch {
    return NONE;
  }
}

export function save(owner: string, { wallets, route, waiting }: Kept) {
  try {
    localStorage.setItem(key(owner), JSON.stringify({ wallets, route, waiting }));
  } catch {
    // A private window may refuse. Then it lasts as long as the page.
  }
}
