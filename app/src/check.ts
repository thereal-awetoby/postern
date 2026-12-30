import { isAddress } from 'viem';
import type { Book, Payment, Wallet } from './book.ts';
import { open, shielded } from './zcash.ts';

/** What is wrong with a BNB address as a place for private money, or nothing. */
export function faultOf(text: string, book: Book): string | null {
  if (!isAddress(text)) return text.length >= 42 || !/^0?x?[0-9a-f]*$/i.test(text) ? 'That is not a BNB address.' : null;
  if (text.toLowerCase() === book.address.toLowerCase()) return 'That is the address people know. The money would be back where it started.';
  return null;
}

/** What gives a wallet away as the owner's, or as someone's, or nothing. */
export function tieOf({ address, linked, used }: Wallet, book: Book) {
  if (linked) return linked;
  if (book.payments.some((p) => p.from?.toLowerCase() === address.toLowerCase())) return 'This wallet has paid your known address. Sending here ties the two together.';
  return used ? 'This wallet was used before. Whoever knows it sees this money come in.' : undefined;
}

export type Reuse = 'door' | 'wallet' | null;

/**
 * What a Zcash address was seen next to before. NEAR shows where a refund of a payout would go, right
 * beside the wallet that gets the money. If that address is also on the door, or beside another wallet,
 * anyone can put the two together.
 */
export function seenBefore(zcash: string, { doors, wallets }: Book, to?: string): Reuse {
  if (doors.includes(zcash)) return 'door';
  return wallets.some((w) => w.id !== to && w.refund === zcash) ? 'wallet' : null;
}

/** What is wrong with a Zcash address as the place behind the door, or nothing. */
export function faultOfZcash(text: string, book: Book, test = false): string | null {
  const start = test ? 'utest1' : 'u1';
  if (/^t/i.test(text)) return `That one is public. Use an address that starts with ${start}.`;
  if (test && text.startsWith('u1')) return 'That one is for real ZEC. Here it has to start with utest1.';
  if (!start.startsWith(text.slice(0, start.length))) return `Use an address that starts with ${start}.`;
  if (text.length > 30 && !open(text)) return 'That address is cut short or has a typo.';
  const kept = text.length > 30 && shielded(text);
  if (text.length > 30 && !kept) return 'ZEC sent to that one would arrive in public. Use another.';
  if (kept && seenBefore(kept.address, book) === 'wallet') return 'That one took part in a payout. On the door it would tie that wallet to you.';
  return null;
}

/** A payment that came in and is close enough to `usd` for someone to put the two side by side. */
export const twin = (usd: number, payments: Payment[]) => payments.find((p) => p.gone && Math.abs(p.usd - usd) <= p.usd * 0.03);
