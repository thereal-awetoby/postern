import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { formatUnits, isAddress, parseUnits, type Address } from 'viem';
import { signedText, ZEC, type SignedQuote } from '../../app/src/lib/near.ts';
import { shielded } from '../../app/src/zcash.ts';
import type { Keys } from './keys.ts';

const DAY = 864e5;
/** What a swap costs at NEAR, from the ones measured while this was built. */
const SHARE = 0.0035;
const FLAT = 0.1;

const DOLLAR = 10n ** 18n;
const SMALLEST = 1n;
/** Test ZEC is scarce. */
export const LARGEST = 50n;
/** More than a Zcash transaction costs, in zatoshis. */
export const FEE = 100_000;

/** Something is wrong with what was asked, and the message says what. */
export class Refused extends Error {}

/** What comes out for so many dollars, in zatoshis. */
export const intoZatoshis = (dollars: number, zecPrice: number) => Math.floor(((dollars * (1 - SHARE) - FLAT) / zecPrice) * 1e8);

/** Money that moves now has to arrive too. So without the ZEC for it, it stays where it is. */
export function mustHave(dollars: number, { zecPrice, free = Infinity }: { zecPrice: number; free?: number }) {
  if (intoZatoshis(dollars, zecPrice) + FEE > free) throw new Refused('Our test desk has no test ZEC left right now. Try again later.');
}

const usd = (n: number) => n.toFixed(12);
/** "25.0" and "0.036", which is how NEAR writes amounts. */
const formatted = (units: bigint, decimals: number) => {
  const text = formatUnits(units, decimals);
  return text.includes('.') ? text : `${text}.0`;
};

type Request = Partial<SignedQuote['quoteRequest']>;

function amountOf({ amount, slippageTolerance: slippage = 100 }: Request) {
  if (!Number.isInteger(slippage) || slippage < 0 || slippage > 5_000) throw new Refused('slippageTolerance has to be between 0 and 5000');
  if (!amount || !/^[1-9]\d{0,30}$/.test(amount)) throw new Refused('amount has to be a whole number');
  const units = BigInt(amount);
  if (units < SMALLEST * DOLLAR) throw new Refused(`this desk starts at $${SMALLEST}`);
  if (units > LARGEST * DOLLAR) throw new Refused(`test ZEC is scarce, so this desk stops at $${LARGEST} a swap`);
  return { amount, slippage, units, dollars: Number(formatUnits(units, 18)) };
}

interface Desk {
  /** the test dollars it swaps, by NEAR's kind of name for them */
  dollars: { id: string; name: 'USDT' | 'USDC' }[];
  /** ZEC in dollars */
  zecPrice: number;
  /** ZEC that is still there to pay out, in zatoshis */
  free?: number;
  /** where it takes ZEC */
  zcashAddress: string;
  keys: Keys;
}

/** Answers a request the way NEAR's 1Click service does, signature included. */
export function answer(request: Request, desk: Desk, now = Date.now()): SignedQuote {
  const half = request.destinationAsset === ZEC ? intoZec(request, desk, now) : request.originAsset === ZEC ? intoDollars(request, desk, now) : null;
  if (!half) throw new Refused('this desk swaps test dollars into ZEC, and ZEC into test dollars');
  const quote: SignedQuote = {
    timestamp: new Date(now).toISOString(),
    signature: '',
    quoteRequest: {
      dry: false,
      depositType: 'ORIGIN_CHAIN',
      refundType: 'ORIGIN_CHAIN',
      recipientType: 'DESTINATION_CHAIN',
      deadline: later(now),
      ...(request.quoteWaitingTimeMs && { quoteWaitingTimeMs: request.quoteWaitingTimeMs }),
      ...(request.referral && { referral: request.referral }),
      ...(request.confidentiality && { confidentiality: String(request.confidentiality) }),
      ...half.quoteRequest,
    },
    quote: { timeEstimate: 90, refundFee: '0', deadline: later(now), timeWhenInactive: later(now), ...half.quote },
  };
  return { ...quote, signature: sign(quote, desk.keys.quotes) };
}

const later = (now: number) => new Date(now + 3 * DAY).toISOString();

/** Test dollars that leave a known address. */
function intoZec(request: Request, { dollars: known, zecPrice, free, keys }: Desk, now: number) {
  const { originAsset, refundTo, recipient } = request;
  if (!known.some((d) => d.id === originAsset)) throw new Refused('originAsset is not a token this desk swaps');
  if (request.swapType !== 'EXACT_INPUT') throw new Refused('swapType has to be EXACT_INPUT');
  if (!refundTo || !isAddress(refundTo)) throw new Refused('refundTo has to be a BNB Chain address');
  if (!recipient || !onTestnet(recipient)) throw new Refused('recipient has to be a shielded address on Zcash testnet');
  const { amount, slippage, units, dollars } = amountOf(request);
  mustHave(dollars, { zecPrice, free });
  const out = BigInt(intoZatoshis(dollars, zecPrice));
  return {
    quoteRequest: { swapType: 'EXACT_INPUT', slippageTolerance: slippage, originAsset: originAsset!, destinationAsset: ZEC, amount, refundTo, recipient },
    quote: {
      amountIn: amount,
      amountInFormatted: formatted(units, 18),
      amountInUsd: usd(dollars),
      minAmountIn: amount,
      amountOut: String(out),
      amountOutFormatted: formatted(out, 8),
      amountOutUsd: usd((Number(out) / 1e8) * zecPrice),
      minAmountOut: String((out * BigInt(10_000 - slippage)) / 10_000n),
      withdrawFee: '15000',
      depositAddress: keys.deposit(`${new Date(now).toISOString()} ${refundTo} ${amount}`).address as string,
    },
  };
}

/** ZEC that comes back as an exact amount of test dollars. The memo goes along with the ZEC. */
function intoDollars(request: Request, { dollars: known, zecPrice, zcashAddress, keys }: Desk, now: number) {
  const { destinationAsset, refundTo, recipient } = request;
  const token = known.find((d) => d.id === destinationAsset);
  if (!token) throw new Refused('destinationAsset is not a token this desk swaps');
  if (request.swapType !== 'EXACT_OUTPUT') throw new Refused('swapType has to be EXACT_OUTPUT');
  if (!recipient || !isAddress(recipient)) throw new Refused('recipient has to be a BNB Chain address');
  if (!refundTo || !onTestnet(refundTo)) throw new Refused('refundTo has to be a shielded address on Zcash testnet');
  if (!zcashAddress) throw new Refused('The Zcash wallet of the test desk is still starting. Try again in a minute.');
  const { amount, slippage, units, dollars } = amountOf(request);
  const zatoshis = Math.ceil(((dollars + FLAT) / (1 - SHARE) / zecPrice) * 1e8);
  return {
    quoteRequest: { swapType: 'EXACT_OUTPUT', slippageTolerance: slippage, originAsset: ZEC, destinationAsset: token.id, amount, refundTo, recipient },
    quote: {
      amountIn: String(zatoshis),
      amountInFormatted: formatted(BigInt(zatoshis), 8),
      amountInUsd: usd((zatoshis / 1e8) * zecPrice),
      minAmountIn: String(zatoshis),
      amountOut: amount,
      amountOutFormatted: formatted(units, 18),
      amountOutUsd: usd(dollars),
      minAmountOut: amount,
      withdrawFee: '0',
      depositAddress: zcashAddress,
      depositMemo: writeMemo({ token: token.name, to: recipient, units, zatoshis }, now, keys),
    },
  };
}

const onTestnet = (address: string) => address.startsWith('utest1') && shielded(address) !== null;

interface Payout {
  token: 'USDT' | 'USDC';
  to: Address;
  units: bigint;
  zatoshis: number;
}

/** Says in plain words what the ZEC is for, because the wallet shows it to whoever approves the payment. */
function writeMemo({ token, to, units, zatoshis }: Payout, now: number, keys: Keys) {
  const text = `Postern pays ${formatUnits(units, 18)} ${token} to ${to} on BNB testnet for ${formatUnits(BigInt(zatoshis), 8)} ZEC. Quote ${now}`;
  return `${text} ${keys.seal(text).slice(2, 22)}`;
}

/** The payout in a memo, if the desk wrote it. */
export function readMemo(memo: string, keys: Keys): (Payout & { dollars: string }) | null {
  const text = memo.slice(0, -21);
  const found = /^Postern pays ([\d.]+) (USDT|USDC) to (0x[0-9a-fA-F]{40}) on BNB testnet for ([\d.]+) ZEC\. Quote \d+$/.exec(text);
  if (!found || memo !== `${text} ${keys.seal(text).slice(2, 22)}`) return null;
  const [, dollars, token, to, zec] = found;
  return { token: token as Payout['token'], to: to as Address, units: parseUnits(dollars, 18), zatoshis: Number(parseUnits(zec, 8)), dollars };
}

/** NEAR signs the hash written out in base58, not the hash itself. */
export function sign(quote: SignedQuote, key: Uint8Array) {
  const text = new TextEncoder();
  const hash = base58.encode(sha256(text.encode(signedText(quote))));
  return `ed25519:${base58.encode(ed25519.sign(text.encode(hash), key))}`;
}
