import { formatEther, isAddressEqual, zeroAddress, type Address, type PublicClient } from 'viem';
import { askForQuote, forContract } from '../../app/src/lib/near.ts';
import { dollarAbi, posternAbi, rulesOf, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Events } from './events.ts';
import type { Sender } from './send.ts';

const DOLLAR = 10n ** 18n;
/** Each swap has a flat fee, so very small amounts wait for company. */
const SMALLEST = 5n * DOLLAR;
const REST = 60_000;

interface Setup {
  client: PublicClient;
  sender: Sender;
  at: Deployment;
  events: Events;
  /** where quotes come from: NEAR's service, or our test desk */
  quotes: string;
  /** the most to swap at once, in dollars */
  largest: bigint;
  say?: (line: string) => void;
}

/**
 * Moves what lands in front of an open door.
 *
 * It has no permission of its own. A door set to work by itself lets anyone trigger a move, and
 * the contract decides where the money goes.
 */
export class Mover {
  /** what could not be moved, and until when to leave it */
  private readonly resting = new Map<string, number>();
  private readonly setup: Setup;

  constructor(setup: Setup) {
    this.setup = setup;
  }

  async round() {
    const { events, at, say } = this.setup;
    const jobs = await Promise.all([...events.doors].flatMap(([owner, zcashAddress]) => at.dollars.map((dollar) => this.job(owner, zcashAddress, dollar))));
    for (const job of jobs) {
      if (!job || job.amount < SMALLEST) continue;
      const key = `${job.owner} ${job.dollar.name} ${job.amount}`;
      if ((this.resting.get(key) ?? 0) > Date.now()) continue;
      try {
        await this.move(job);
      } catch (error) {
        this.resting.set(key, Date.now() + REST);
        say?.(`${formatEther(job.amount)} ${job.dollar.name} stays for now: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
      }
    }
  }

  /** How much of a token may move now: what is there, within the approval and what is left of today's limit. */
  private async job(owner: Address, zcashAddress: string, dollar: Deployment['dollars'][number]) {
    const { client, at, sender, largest } = this.setup;
    const token = { address: dollar.address, abi: dollarAbi } as const;
    const balance = await client.readContract({ ...token, functionName: 'balanceOf', args: [owner] });
    if (balance < SMALLEST) return null;
    const [allowed, rules] = await Promise.all([client.readContract({ ...token, functionName: 'allowance', args: [owner, at.postern] }), rulesOf(client, at.postern, owner)]);
    const mine = isAddressEqual(rules.keeper, zeroAddress) || isAddressEqual(rules.keeper, sender.address);
    const amounts = [balance, allowed, rules.dailyCap - rules.used, largest * DOLLAR];
    return { owner, zcashAddress, dollar, maxCostBps: rules.maxCostBps, amount: mine && rules.open ? amounts.reduce((a, b) => (b < a ? b : a)) : 0n };
  }

  private async move({ owner, zcashAddress, dollar, amount, maxCostBps }: NonNullable<Awaited<ReturnType<Mover['job']>>>) {
    const { client, sender, at, quotes, say } = this.setup;
    const quote = await askForQuote(quotes, { from: dollar.id, amount, owner, zcashAddress, maxCostBps });
    const call = { address: at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, dollar.address)] } as const;
    // Asking first costs nothing, and says why the contract would refuse.
    await client.simulateContract({ ...call, account: sender.address });
    say?.(`${formatEther(amount)} ${dollar.name} went through a door in ${await sender.write(call)}`);
  }
}
