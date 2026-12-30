import { parseUnits, sha256, type Address } from 'viem';
import { NEAR } from './hosts.ts';
import { askForQuote, forContract } from './near.ts';
import { contracts } from './network';
import { known } from './roads';
import { connect, posternAbi, signatureAbi } from './testnet.ts';

const USDT = '0x55d398326f99059fF775485246999027B3197955';
const USDT_ID = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';

export interface Checked {
  dollars: string;
  zec: string;
  /** what the contract says about the quote, and about the same one with another amount in it */
  real: boolean;
  changed: boolean;
}

/**
 * Asks NEAR's live service for a quote from real USDT to real ZEC, and has the contract on BNB
 * testnet check who signed it. Nothing is paid, so the quote just runs out.
 */
export async function checkLiveQuote(owner: Address, zcashAddress: string): Promise<Checked> {
  const client = connect(undefined, known.fetch);
  const { live } = await contracts();
  const [quote, near] = await Promise.all([
    askForQuote(NEAR, { from: USDT_ID, amount: parseUnits('25', 18), owner, zcashAddress, maxCostBps: 300 }, known.fetch),
    client.readContract({ address: live, abi: posternAbi, functionName: 'near' }),
  ]);
  const signed = async (q: ReturnType<typeof forContract>) => {
    const text = await client.readContract({ address: live, abi: posternAbi, functionName: 'quoteText', args: [q] });
    return client.readContract({ address: near, abi: signatureAbi, functionName: 'valid', args: [sha256(text), q.r, q.s] });
  };
  const q = forContract(quote, USDT);
  const [real, changed] = await Promise.all([signed(q), signed({ ...q, amountOut: q.amountOut + 1n })]);
  return { dollars: Number(quote.quote.amountInFormatted).toString(), zec: Number(quote.quote.amountOutFormatted).toFixed(4), real, changed };
}
