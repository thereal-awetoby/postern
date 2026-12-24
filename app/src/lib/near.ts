import { base58 } from '@scure/base';
import { bytesToHex, type Address } from 'viem';

/** ZEC, by the name NEAR Intents has for it. */
export const ZEC = 'nep141:zec.omft.near';

/** A quote as NEAR's 1Click service returns it. */
export interface SignedQuote {
  timestamp: string;
  /** "ed25519:" and 64 bytes in base58 */
  signature: string;
  quoteRequest: {
    dry: boolean;
    swapType: string;
    slippageTolerance: number;
    originAsset: string;
    depositType: string;
    destinationAsset: string;
    amount: string;
    refundTo: string;
    refundType: string;
    recipient: string;
    recipientType: string;
    deadline: string;
    quoteWaitingTimeMs?: number;
    referral?: string;
  };
  quote: {
    amountIn: string;
    amountInFormatted: string;
    amountInUsd: string;
    minAmountIn: string;
    amountOut: string;
    amountOutFormatted: string;
    amountOutUsd: string;
    minAmountOut: string;
    timeEstimate: number;
    refundFee: string;
    withdrawFee: string;
    deadline: string;
    timeWhenInactive: string;
    depositAddress: string;
  };
}

/** The text NEAR hashes and signs: the request, the answer and the time as JSON with sorted keys. */
export function signedText({ quoteRequest: r, quote, timestamp }: SignedQuote) {
  const all: Record<string, unknown> = {
    dry: r.dry,
    swapType: r.swapType,
    slippageTolerance: r.slippageTolerance,
    originAsset: r.originAsset,
    depositType: r.depositType,
    destinationAsset: r.destinationAsset,
    amount: r.amount,
    refundTo: r.refundTo,
    refundType: r.refundType,
    recipient: r.recipient,
    recipientType: r.recipientType,
    quoteWaitingTimeMs: r.quoteWaitingTimeMs,
    referral: r.referral,
    ...quote,
    timestamp,
  };
  return JSON.stringify(Object.fromEntries(Object.keys(all).sort().map((key) => [key, all[key]])));
}

/** The same quote as the contract takes it. */
export function forContract({ quoteRequest: r, quote: q, timestamp, signature }: SignedQuote, token: Address) {
  const bytes = base58.decode(signature.replace('ed25519:', ''));
  return {
    owner: r.refundTo as Address,
    token,
    depositAddress: q.depositAddress as Address,
    amountIn: BigInt(q.amountIn),
    minAmountIn: BigInt(q.minAmountIn),
    amountOut: BigInt(q.amountOut),
    minAmountOut: BigInt(q.minAmountOut),
    refundFee: BigInt(q.refundFee),
    withdrawFee: BigInt(q.withdrawFee),
    slippage: BigInt(r.slippageTolerance),
    timeEstimate: BigInt(q.timeEstimate),
    waitMs: BigInt(r.quoteWaitingTimeMs ?? 0),
    swapType: r.swapType,
    referral: r.referral ?? '',
    recipient: r.recipient,
    amountInFormatted: q.amountInFormatted,
    amountInUsd: q.amountInUsd,
    amountOutFormatted: q.amountOutFormatted,
    amountOutUsd: q.amountOutUsd,
    deadline: q.deadline,
    timeWhenInactive: q.timeWhenInactive,
    timestamp,
    r: bytesToHex(bytes.slice(0, 32)),
    s: bytesToHex(bytes.slice(32)),
  };
}

export interface Ask {
  /** the token to swap, by NEAR's name for it */
  from: string;
  amount: bigint;
  owner: Address;
  zcashAddress: string;
  /** the most the owner lets a swap cost */
  maxCostBps: number;
}

/** Asks for a signed quote from a BNB Chain token to ZEC. `service` is NEAR's address, or our test desk's. */
export async function askForQuote(service: string, { from, amount, owner, zcashAddress, maxCostBps }: Ask): Promise<SignedQuote> {
  const response = await fetch(`${service}/v0/quote`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      dry: false,
      swapType: 'EXACT_INPUT',
      // The price may move by this much before the swap is called off. It counts toward the owner's limit.
      slippageTolerance: Math.min(100, maxCostBps >> 1),
      originAsset: from,
      depositType: 'ORIGIN_CHAIN',
      destinationAsset: ZEC,
      amount: String(amount),
      refundTo: owner,
      refundType: 'ORIGIN_CHAIN',
      recipient: zcashAddress,
      recipientType: 'DESTINATION_CHAIN',
      deadline: new Date(Date.now() + 2 * 36e5).toISOString(),
      quoteWaitingTimeMs: 3000,
      referral: 'postern',
    }),
  });
  const answer = (await response.json()) as SignedQuote & { message?: string };
  if (!response.ok) throw new Error(answer.message ?? `the quote service answered ${response.status}`);
  return answer;
}
