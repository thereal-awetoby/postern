import { decodeFunctionData, formatUnits, isAddressEqual, parseEventLogs, sha256, toBytes, TransactionNotFoundError, TransactionReceiptNotFoundError, zeroAddress } from 'viem';
import type { In, Out, Proof } from '../proof.ts';
import { OTHER_NODES } from './hosts.ts';
import { forContract, signedText } from './near.ts';
import { contracts } from './network';
import { apart, known } from './roads';
import { connect, dollarAbi, posternAbi, signatureAbi } from './testnet.ts';

export interface Facts {
  /** for each payment: the contract moved it, just as the proof says */
  ins: boolean[];
  /** for each payout: NEAR signed the quote for this wallet, and the money arrived there */
  outs: { signed: boolean; paid: boolean }[];
}

/** A transaction that does not exist is an answer too. Anything else that goes wrong is not. */
const orNot = <T>(job: Promise<T>) =>
  job.catch((error: unknown) => {
    if (error instanceof TransactionNotFoundError || error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  });

/** Asks BNB Chain whether a proof is true. As in the rest of the site, no node is asked about both sides. */
export async function askChain({ known: owner, wallet, ins, outs }: Proof): Promise<Facts> {
  const at = await contracts();
  const [here, there] = [connect(undefined, known.fetch), connect(OTHER_NODES, apart.fetch)];

  const wentIn = async ({ tx, usd, token, zec, at: time }: In) => {
    const [receipt, call] = await Promise.all([orNot(here.getTransactionReceipt({ hash: tx })), orNot(here.getTransaction({ hash: tx }))]);
    if (!receipt || !call) return false;
    const moved = parseEventLogs({ abi: posternAbi, eventName: 'Moved', logs: receipt.logs }).find((e) => isAddressEqual(e.address, at.postern) && isAddressEqual(e.args.owner, owner));
    if (!moved) return false;
    const quote = decodeFunctionData({ abi: posternAbi, data: call.input }).args![0] as ReturnType<typeof forContract>;
    const name = at.dollars.find((d) => isAddressEqual(d.address, moved.args.token))?.name;
    return name === token && Number(formatUnits(moved.args.amount, 18)) === usd && Number(quote.amountOut) / 1e8 === zec && Date.parse(quote.timestamp) === time;
  };

  const cameBack = async ({ tx, token, quote }: Out) => {
    const { r, s } = forContract(quote, zeroAddress);
    const dollar = at.dollars.find((d) => d.name === token && d.id === quote.quoteRequest.destinationAsset);
    const [valid, receipt] = await Promise.all([
      there.readContract({ address: at.near, abi: signatureAbi, functionName: 'valid', args: [sha256(toBytes(signedText(quote))), r, s] }),
      orNot(there.getTransactionReceipt({ hash: tx })),
    ]);
    const arrived = parseEventLogs({ abi: dollarAbi, eventName: 'Transfer', logs: receipt?.logs ?? [] });
    return {
      signed: valid && quote.quoteRequest.recipient.toLowerCase() === wallet.toLowerCase(),
      paid: !!dollar && arrived.some((e) => isAddressEqual(e.address, dollar.address) && isAddressEqual(e.args.to, wallet) && String(e.args.value) === quote.quote.amountOut),
    };
  };

  const [a, b] = await Promise.all([Promise.all(ins.map(wentIn)), Promise.all(outs.map(cameBack))]);
  return { ins: a, outs: b };
}
