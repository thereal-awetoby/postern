import { isAddress } from 'viem';
import type { Book, Payment } from './sample';
import { open, shielded } from './zcash.ts';

/** What is wrong with a BNB address as a place for private money, or nothing. */
export function faultOf(text: string, book: Book): string | null {
  if (!isAddress(text)) return text.length >= 42 || !/^0?x?[0-9a-f]*$/i.test(text) ? 'That is not a BNB address.' : null;
  if (text.toLowerCase() === book.address.toLowerCase()) return 'That is the address people know. The money would be back where it started.';
  return null;
}

/** What is wrong with a Zcash address as the place behind the door, or nothing. */
export function faultOfZcash(text: string): string | null {
  if (/^t/i.test(text)) return 'That one is public. Use an address that starts with u1.';
  if (!'utest1'.startsWith(text.slice(0, 6)) && !text.startsWith('u1')) return 'Use an address that starts with u1.';
  if (text.length > 30 && !open(text)) return 'That address is cut short or has a typo.';
  if (text.length > 30 && !shielded(text)) return 'ZEC sent to that one would arrive in public. Use another.';
  return null;
}

/** A payment that came in and is close enough to `usd` for someone to put the two side by side. */
export const twin = (usd: number, payments: Payment[]) => payments.find((p) => p.gone && Math.abs(p.usd - usd) <= p.usd * 0.03);
