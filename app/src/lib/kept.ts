import type { Book } from '../book';

/** What the page knew last time. It stays in this browser. */
export interface Kept {
  book: Book;
  /** the contract it was read from, the block of the last event in there, and where older ones go on */
  postern: string;
  last: number;
  rest: number;
}

const key = (owner: string) => `postern ${owner.toLowerCase()}`;

export function load(owner: string): Kept | null {
  try {
    return JSON.parse(localStorage.getItem(key(owner))!);
  } catch {
    return null;
  }
}

/**
 * The address people know, if this one is a private wallet behind it. Such a wallet must never be
 * taken for a public address: the site would ask about both in the same place.
 */
export function inFront(address: string): string | null {
  try {
    const all = Object.keys(localStorage).filter((k) => k.startsWith('postern 0x'));
    const books = all.map((k) => (JSON.parse(localStorage.getItem(k)!) as Kept).book);
    return books.find((b) => b.wallets.some((w) => w.address.toLowerCase() === address.toLowerCase()))?.address ?? null;
  } catch {
    return null;
  }
}

export function save(owner: string, kept: Kept) {
  try {
    localStorage.setItem(key(owner), JSON.stringify(kept));
  } catch {
    // A private window may refuse. Then it lasts as long as the page.
  }
}
