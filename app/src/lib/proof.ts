import { parseUnits, sha256, type Address } from 'viem';
import { NEAR } from './hosts.ts';
import { askForQuote, confidential, forContract } from './near.ts';
import { contracts, DESK } from './network';
import { known } from './roads';
import { connect, posternAbi, signatureAbi } from './testnet.ts';

const USDT = '0x55d398326f99059fF775485246999027B3197955';
const USDT_ID = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';

export interface Checked {
  dollars: string;
  zec: string;
  /** whether the swap would stay off NEAR's public chain */
  confidential: boolean;
  /** what the contract says about the quote, and about the same one with another amount in it */
  real: boolean;
  changed: boolean;
  contract: Address;
}

/**
 * Asks NEAR's live service for a quote from real USDT to real ZEC, and has the contract on BNB
 * testnet check who signed it. Nothing is paid, so the quote just runs out. For a confidential one the
 * desk has to ask, because NEAR gives those only to partners. NEAR signs both kinds the same way.
 */
export async function checkLiveQuote(owner: Address, zcashAddress: string): Promise<Checked> {
  const client = connect(undefined, known.fetch);
  const { live, confidential: kind } = await contracts();
  const [quote, near] = await Promise.all([
    askForQuote(kind ? `${DESK}/near` : NEAR, { from: USDT_ID, amount: parseUnits('25', 18), owner, zcashAddress, maxCostBps: 300, confidentiality: kind ?? 'public' }, known.fetch),
    client.readContract({ address: live, abi: posternAbi, functionName: 'near' }),
  ]);
  const signed = async (q: ReturnType<typeof forContract>) => {
    const text = await client.readContract({ address: live, abi: posternAbi, functionName: 'quoteText', args: [q] });
    return client.readContract({ address: near, abi: signatureAbi, functionName: 'valid', args: [sha256(text), q.r, q.s] });
  };
  const q = forContract(quote, USDT);
  const [real, changed] = await Promise.all([signed(q), signed({ ...q, amountOut: q.amountOut + 1n })]);
  return { dollars: Number(quote.quote.amountInFormatted).toString(), zec: Number(quote.quote.amountOutFormatted).toFixed(4), confidential: confidential(quote), real, changed, contract: live };
}
