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
    /** 'basic' or 'advanced' if the swap is not on NEAR's public chain. NEAR says so here, but does not sign it. */
    confidentiality?: string;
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
    /** has to go along with the deposit, on chains that have memos */
    depositMemo?: string;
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
  confidentiality?: string;
}

type Request = Omit<SignedQuote['quoteRequest'], 'dry' | 'depositType' | 'refundType' | 'recipientType' | 'deadline'>;

/**
 * NEAR lists every ordinary swap for anyone to read: how much, when, from where and to whom. A
 * confidential one settles on a private chain of NEAR's instead.
 */
async function ask(service: string, request: Request, get = fetch): Promise<SignedQuote> {
  const response = await get(`${service}/v0/quote`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      dry: false,
      depositType: 'ORIGIN_CHAIN',
      refundType: 'ORIGIN_CHAIN',
      recipientType: 'DESTINATION_CHAIN',
      deadline: new Date(Date.now() + 2 * 36e5).toISOString(),
      quoteWaitingTimeMs: 3000,
      confidentiality: 'advanced',
      ...request,
    }),
  });
  const answer = (await response.json()) as SignedQuote & { message?: string };
  if (!response.ok) throw new Error(answer.message ?? `the quote service answered ${response.status}`);
  if ((request.confidentiality ?? 'advanced') !== 'public' && !confidential(answer)) throw new Error('NEAR would show that swap to everyone, so nothing was sent.');
  return answer;
}

export const confidential = ({ quoteRequest: { confidentiality = 'public' } }: SignedQuote) => confidentiality !== 'public';

/**
 * Asks for a signed quote from a BNB Chain token to ZEC. `service` is NEAR's address, or our test
 * desk's, and `get` is the way there.
 */
export const askForQuote = (service: string, { from, amount, owner, zcashAddress, maxCostBps, confidentiality }: Ask, get?: typeof fetch) => {
  const request = {
    swapType: 'EXACT_INPUT',
    // The price may move by this much before the swap is called off. It counts toward the owner's limit.
    slippageTolerance: Math.min(100, Math.floor(maxCostBps / 3)),
    originAsset: from,
    destinationAsset: ZEC,
    amount: String(amount),
    refundTo: owner,
    recipient: zcashAddress,
    referral: 'postern',
    ...(confidentiality && { confidentiality }),
  };
  return ask(service, request, get);
};

/**
 * Asks for a quote from ZEC back to an exact amount of a BNB Chain token. `zcashAddress` takes the
 * refund if there is one. NEAR sees it, so it has to be one that was never used before. NEAR also sees
 * who a request was made with, so this one does not say Postern: the few who use it would stand out.
 */
export const askForReturn = (service: string, { to, amount, owner, zcashAddress }: { to: string; amount: bigint; owner: Address; zcashAddress: string }, get?: typeof fetch) =>
  ask(service, { swapType: 'EXACT_OUTPUT', slippageTolerance: 100, originAsset: ZEC, destinationAsset: to, amount: String(amount), refundTo: zcashAddress, recipient: owner }, get);
