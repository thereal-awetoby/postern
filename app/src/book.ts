import { FLAT, SHARE, type Part } from './plan.ts';

export interface Payment {
  id: string;
  usd: number;
  token: 'USDT' | 'USDC';
  /** who paid, or nothing when the money was there before */
  from?: string;
  at: number;
  /** when it went through the door */
  gone?: number;
  /** Where to read the two halves of its trip. The second one takes a minute or two. */
  trip?: { bnb: string; zec: number; zcash?: string; done?: boolean };
}

export interface Wallet {
  id: string;
  name: string;
  address: string;
  usd: number;
  /** the token it keeps its dollars in */
  holds: 'USDT' | 'USDC';
  /** still to come: planned, or on its way */
  coming: Part[];
  /** what arrived, newest first */
  came: Part[];
  /** why a payment here would tie the two sides together */
  linked?: string;
  /** whether anything had happened in it before it was added here */
  used?: boolean;
  /** its address was typed in, and nothing was sent there yet */
  typed?: boolean;
  /** the Zcash address that would take a refund of the payouts to it */
  refund?: string;
}

export interface Rules {
  open: boolean;
  perDay: number;
  /** the most a swap may cost, in percent */
  cost: number;
  auto: boolean;
  /** the Zcash address behind the door */
  to: string;
}

/** Everything on the page. The tour makes it up, and a connected wallet reads it from the two chains. */
export interface Book {
  address: string;
  outside: number;
  /** shielded, and on its way there */
  balance: number;
  arriving: number;
  /** it has arrived, and the owner's Zcash wallet has not looked yet */
  unseen?: boolean;
  payments: Payment[];
  wallets: Wallet[];
  /** where new money ends up: 'stay', or the id of a wallet */
  route: string;
  /** in the private balance, meant for that wallet, and waiting for the owner's yes */
  waiting: number;
  /** what one ZEC costs */
  zec: number;
  /** gone through today */
  used: number;
  door: Rules;
  /** every Zcash address that was on the door at some time */
  doors: string[];
}

/** An address nothing is known about yet. */
export const empty: Omit<Book, 'address'> = {
  outside: 0,
  balance: 0,
  arriving: 0,
  payments: [],
  wallets: [],
  route: 'stay',
  waiting: 0,
  zec: 0,
  used: 0,
  door: { open: false, perDay: 500, cost: 3, auto: true, to: '' },
  doors: [],
};

export const total = (parts: Part[]) => parts.reduce((sum, p) => sum + p.usd, 0);

/** All that is on the private side. */
export const kept = (b: Book) => b.balance + b.arriving + b.wallets.reduce((sum, w) => sum + w.usd + total(w.coming), 0);

/** The owner's wallets, without an address that was only typed in. */
export const settled = (b: Book) => b.wallets.filter((w) => !w.typed || w.id === b.route);

/** A payment that would go over the daily limit waits for the next day. */
export const overLimit = (b: Book, p: Payment) => b.used + p.usd > b.door.perDay;

/** Every swap has a flat fee. When that is more than the owner allows, the money waits for more to come. */
export const tooSmall = (b: Book, p: Payment) => {
  const usd = b.payments.reduce((sum, x) => sum + (!x.gone && x.token === p.token ? x.usd : 0), 0);
  // The price may slip by a third of what the owner allows, one percent at most.
  return SHARE + FLAT / usd + Math.min(0.01, b.door.cost / 300) > b.door.cost / 100;
};
