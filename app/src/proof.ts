import { isAddress, isAddressEqual, isHash, recoverMessageAddress, sha256, size as bytes, toBytes, zeroAddress, type Address, type Hash, type Hex } from 'viem';
import type { Book, Wallet } from './book.ts';
import { forContract, signedText, type SignedQuote } from './lib/near.ts';

/** Money that went in at the door. */
export interface In {
  tx: Hash;
  usd: number;
  token: string;
  zec: number;
  at: number;
  /** the transaction that brought the ZEC */
  zcash?: string;
}

/** Money that came back, with the quote NEAR signed for it. */
export interface Out {
  tx: Hash;
  token: string;
  quote: SignedQuote;
  /** the transaction that paid for it in ZEC */
  zcash?: string;
}

/** What the owner of two addresses says about them to one reader. */
export interface Claim {
  reader: string;
  made: number;
  /** the address people pay */
  known: Address;
  /** the wallet the money came back to */
  wallet: Address;
  ins: In[];
  outs: Out[];
}

export interface Proof extends Claim {
  signed: { known?: Hex; wallet?: Hex };
}

const TXID = /^[\da-f]{64}$/;
/** The page can do without one that a wallet writes in some other way. */
const txidOf = (text = '') => (TXID.test(text.toLowerCase()) ? text.toLowerCase() : undefined);

/** When a quote was made. NEAR signs the time as well. */
export const madeAt = ({ quote }: Out) => Date.parse(quote.timestamp);
const spent = ({ quote }: Out) => Number(quote.quote.amountInFormatted);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/**
 * The payouts to one wallet, and the payments right before them until they are covered. The rest of
 * what the owner does is nobody's business.
 */
export function claimFor(book: Book, wallet: Wallet, reader: string, made = Date.now()): Claim {
  const outs = wallet.came
    .flatMap(({ came, left }): Out[] => (came && left?.quote ? [{ tx: came as Hash, token: wallet.holds, quote: left.quote, zcash: txidOf(left.txid) }] : []))
    .sort((a, b) => madeAt(a) - madeAt(b));
  const before = book.payments.filter((p) => p.gone && p.trip).sort((a, b) => b.gone! - a.gone!);
  const ins: In[] = [];
  outs.forEach((out, i) => {
    const need = sum(outs.slice(0, i + 1).map(spent));
    while (sum(ins.map((m) => m.zec)) < need) {
      const next = before.findIndex((p) => p.gone! <= madeAt(out));
      if (next < 0) break;
      const [{ usd, token, gone, trip }] = before.splice(next, 1);
      ins.push({ tx: trip!.bnb as Hash, usd, token, zec: trip!.zec, at: gone!, zcash: txidOf(trip!.zcash) });
    }
  });
  return { reader, made, known: book.address as Address, wallet: wallet.address as Address, ins: ins.sort((a, b) => a.at - b.at), outs };
}

/** Whether enough had gone in before each payout. It is counted in ZEC, so the price does not matter. */
export const covered = ({ ins, outs }: Claim) =>
  outs.every((out) => {
    const until = madeAt(out);
    return sum(ins.filter((m) => m.at <= until).map((m) => m.zec)) + 1e-9 >= sum(outs.filter((o) => madeAt(o) <= until).map(spent));
  });

const minute = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
const onZcash = ({ zcash }: In | Out) => (zcash ? [`Zcash ${zcash}`] : []);

/** The text both addresses sign. The wallet shows it, so it is written to be read. */
export const textOf = ({ reader, made, known, wallet, ins, outs }: Claim) =>
  [
    'Both of these addresses are mine.',
    `People pay me at ${known}`,
    `I keep money in ${wallet}`,
    '',
    'Into Zcash:',
    ...ins.flatMap((m) => [`${minute(m.at)}, ${m.usd} ${m.token} for ${m.zec} ZEC`, m.tx, ...onZcash(m)]),
    '',
    'Back from Zcash:',
    ...outs.flatMap((o) => [`${minute(madeAt(o))}, ${o.quote.quote.amountOutFormatted} ${o.token} for ${o.quote.quote.amountInFormatted} ZEC`, o.tx, ...onZcash(o), `Quote ${sha256(toBytes(signedText(o.quote)))}`]),
    '',
    `This is for ${reader} and nobody else.`,
    `BNB testnet, ${minute(made)} UTC`,
  ].join('\n');

/** Who signed it. A signature under another text, or by someone else, counts for nothing. */
export async function signersOf(proof: Proof) {
  const message = textOf(proof);
  const by = async (who: Address, signature?: Hex) => !!signature && (await recoverMessageAddress({ message, signature }).then((a) => isAddressEqual(a, who), () => false));
  const [known, wallet] = await Promise.all([by(proof.known, proof.signed.known), by(proof.wallet, proof.signed.wallet)]);
  return { known, wallet };
}

export const write = (proof: Proof) => JSON.stringify({ postern: 'proof', ...proof }, null, 1);

const word = (v: unknown, most = 200): v is string => typeof v === 'string' && v.length > 0 && v.length <= most;
const size = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e15;
/** NEAR's own answers have an empty list in them. */
const plain = (o: object) => Object.values(o).every((v) => (['string', 'number', 'boolean'].includes(typeof v) || (Array.isArray(v) && !v.length)) && String(v).length < 2000);
/** Everything in it is a plain value, and it has the numbers and the signature that the contract needs. */
const whole = (quote: SignedQuote) => {
  const { r, s } = forContract(quote, zeroAddress);
  return plain(quote.quoteRequest) && plain(quote.quote) && bytes(r) === 32 && bytes(s) === 32;
};
const signature = (v: unknown) => v === undefined || (word(v) && /^0x[\da-f]{130}$/i.test(v));
const txid = (v: unknown) => v === undefined || (word(v) && TXID.test(v));
const once = (list: { tx: Hash }[]) => list.length > 0 && list.length <= 200 && new Set(list.map((x) => x.tx.toLowerCase())).size === list.length;

/** Reads a file that someone sent. Anything can be in it, so every value is looked at before it is used. */
export function read(text: string): Proof | null {
  try {
    const { postern, reader, made, known, wallet, ins, outs, signed } = JSON.parse(text) as Proof & { postern: string };
    const fine =
      postern === 'proof' &&
      word(reader, 80) &&
      !/[\r\n]/.test(reader) &&
      size(made) &&
      isAddress(known) &&
      isAddress(wallet) &&
      ins.every((m) => isHash(m.tx) && txid(m.zcash) && word(m.token, 12) && size(m.usd) && size(m.zec) && size(m.at)) &&
      outs.every((o) => isHash(o.tx) && txid(o.zcash) && word(o.token, 12) && size(madeAt(o)) && size(spent(o)) && whole(o.quote)) &&
      once(ins) &&
      once(outs) &&
      signature(signed.known) &&
      signature(signed.wallet);
    return fine ? { reader, made, known, wallet, ins, outs, signed: { known: signed.known, wallet: signed.wallet } } : null;
  } catch {
    return null;
  }
}
