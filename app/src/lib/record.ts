import { concat, decodeFunctionData, encodeFunctionData, hexToString, stringToHex, type Address, type Hex, type PublicClient } from 'viem';
import { historyOf, posternAbi, rulesOf } from './testnet.ts';

type Rules = readonly [zcashAddress: string, keeper: Address, maxCostBps: number, dailyCap: bigint];

/** The call that opens a door, with a text behind it. The contract does not read that far, but it is there for anyone who does. */
export const openWith = (rules: Rules, text: string) => concat([encodeFunctionData({ abi: posternAbi, functionName: 'open', args: rules }), stringToHex(text)]);

export function textBehind(input: Hex): string {
  const { functionName, args } = decodeFunctionData({ abi: posternAbi, data: input });
  if (functionName !== 'open') return '';
  return hexToString(`0x${input.slice(encodeFunctionData({ abi: posternAbi, functionName, args }).length)}`);
}

/** The newest text an owner left behind an opening of the door. It takes no list and no server to find it. */
export async function newestText(client: PublicClient, postern: Address, owner: Address): Promise<string | null> {
  const { last } = await rulesOf(client, postern, owner);
  let steps = 0;
  for await (const { events } of historyOf(client, postern, owner, last)) {
    for (const event of events) {
      if (event.eventName !== 'Opened') continue;
      const text = textBehind((await client.getTransaction({ hash: event.transactionHash })).input);
      if (text) return text;
    }
    if (++steps === 12) break;
  }
  return null;
}
