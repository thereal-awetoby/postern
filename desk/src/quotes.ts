import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { formatUnits, isAddress } from 'viem';
import { signedText, ZEC, type SignedQuote } from '../../app/src/lib/near.ts';
import { shielded } from '../../app/src/zcash.ts';
import type { Keys } from './keys.ts';

const DAY = 864e5;
/** What a swap out costs at NEAR, from the ones measured while this was built. */
const SHARE = 0.0035;
const FLAT = 0.1;

const DOLLAR = 10n ** 18n;
const SMALLEST = 1n;
/** Test ZEC is scarce. */
export const LARGEST = 50n;

/** Something is wrong with what was asked, and the message says what. */
export class Refused extends Error {}

const usd = (n: number) => n.toFixed(12);
/** "25.0" and "0.036", which is how NEAR writes amounts. */
const formatted = (units: bigint, decimals: number) => {
  const text = formatUnits(units, decimals);
  return text.includes('.') ? text : `${text}.0`;
};

/** Answers a request for test dollars into ZEC the way NEAR's 1Click service does, signature included. */
export function answer(request: Partial<SignedQuote['quoteRequest']>, tokens: string[], zecPrice: number, keys: Keys, now = Date.now()): SignedQuote {
  const { originAsset, refundTo, recipient, amount, slippageTolerance: slippage = 100, quoteWaitingTimeMs, referral } = request;
  if (!originAsset || !tokens.includes(originAsset)) throw new Refused('originAsset is not a token this desk swaps');
  if (request.destinationAsset !== ZEC) throw new Refused('destinationAsset has to be ZEC');
  if (request.swapType !== 'EXACT_INPUT') throw new Refused('swapType has to be EXACT_INPUT');
  if (!refundTo || !isAddress(refundTo)) throw new Refused('refundTo has to be a BNB Chain address');
  if (!recipient?.startsWith('utest1') || !shielded(recipient)) throw new Refused('recipient has to be a shielded address on Zcash testnet');
  if (!Number.isInteger(slippage) || slippage < 0 || slippage > 5_000) throw new Refused('slippageTolerance has to be between 0 and 5000');
  if (!amount || !/^[1-9]\d{0,30}$/.test(amount)) throw new Refused('amount has to be a whole number');

  const amountIn = BigInt(amount);
  if (amountIn < SMALLEST * DOLLAR) throw new Refused(`this desk starts at $${SMALLEST}`);
  if (amountIn > LARGEST * DOLLAR) throw new Refused(`test ZEC is scarce, so this desk stops at $${LARGEST} a swap`);
  const dollars = Number(formatUnits(amountIn, 18));
  const amountOut = BigInt(Math.floor(((dollars * (1 - SHARE) - FLAT) / zecPrice) * 1e8));

  const timestamp = new Date(now).toISOString();
  const later = new Date(now + 3 * DAY).toISOString();
  const quote: SignedQuote = {
    timestamp,
    signature: '',
    quoteRequest: {
      dry: false,
      swapType: 'EXACT_INPUT',
      slippageTolerance: slippage,
      originAsset,
      depositType: 'ORIGIN_CHAIN',
      destinationAsset: ZEC,
      amount,
      refundTo,
      refundType: 'ORIGIN_CHAIN',
      recipient,
      recipientType: 'DESTINATION_CHAIN',
      deadline: later,
      ...(quoteWaitingTimeMs && { quoteWaitingTimeMs }),
      ...(referral && { referral }),
    },
    quote: {
      amountIn: amount,
      amountInFormatted: formatted(amountIn, 18),
      amountInUsd: usd(dollars),
      minAmountIn: amount,
      amountOut: String(amountOut),
      amountOutFormatted: formatted(amountOut, 8),
      amountOutUsd: usd((Number(amountOut) / 1e8) * zecPrice),
      minAmountOut: String((amountOut * BigInt(10_000 - slippage)) / 10_000n),
      timeEstimate: 90,
      refundFee: '0',
      withdrawFee: '15000',
      deadline: later,
      timeWhenInactive: later,
      depositAddress: keys.deposit(`${timestamp} ${refundTo} ${amount}`).address,
    },
  };
  return { ...quote, signature: sign(quote, keys.quotes) };
}

/** NEAR signs the hash written out in base58, not the hash itself. */
export function sign(quote: SignedQuote, key: Uint8Array) {
  const text = new TextEncoder();
  const hash = base58.encode(sha256(text.encode(signedText(quote))));
  return `ed25519:${base58.encode(ed25519.sign(text.encode(hash), key))}`;
}
