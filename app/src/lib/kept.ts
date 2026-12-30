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

export function save(owner: string, kept: Kept) {
  try {
    localStorage.setItem(key(owner), JSON.stringify(kept));
  } catch {
    // A private window may refuse. Then it lasts as long as the page.
  }
}
