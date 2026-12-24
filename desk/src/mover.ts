import { isAddressEqual, parseEventLogs, zeroAddress, type Address, type PublicClient } from 'viem';
import { askForQuote, forContract } from '../../app/src/lib/near.ts';
import { dollarAbi, eventsBetween, posternAbi, rulesOf, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Sender } from './send.ts';

const DOLLAR = 10n ** 18n;
/** Each swap has a flat fee, so very small amounts wait for company. */
const SMALLEST = 5n * DOLLAR;
/** Nodes can be a few blocks apart, so the newest blocks are read twice. */
const OVERLAP = 20n;
const REST = 60_000;

interface Setup {
  client: PublicClient;
  sender: Sender;
  at: Deployment;
  /** where quotes come from: NEAR's service, or our test desk */
  quotes: string;
  /** the most to swap at once, in dollars */
  largest: bigint;
  say?: (line: string) => void;
}

/**
 * Watches every open door and moves what lands in front of it.
 *
 * It has no permission of its own. A door set to work by itself lets anyone trigger a move, and
 * the contract decides where the money goes.
 */
export class Mover {
  /** the Zcash address behind each open door */
  readonly doors = new Map<Address, string>();
  /** what could not be moved, and until when to leave it */
  private readonly resting = new Map<string, number>();
  private readonly setup: Setup;
  private next: bigint;

  constructor(setup: Setup) {
    this.setup = setup;
    this.next = setup.at.since;
  }

  /** Reads what changed, then moves what can move. */
  async round() {
    await this.look();
    const jobs = await Promise.all([...this.doors].flatMap(([owner, zcashAddress]) => this.setup.at.dollars.map((dollar) => this.job(owner, zcashAddress, dollar))));
    for (const job of jobs) {
      const key = `${job.owner} ${job.dollar.name} ${job.amount}`;
      if (job.amount < SMALLEST || (this.resting.get(key) ?? 0) > Date.now()) continue;
      try {
        await this.move(job);
      } catch (error) {
        this.resting.set(key, Date.now() + REST);
        this.setup.say?.(`${job.dollar.name} of ${job.owner} stays for now: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
      }
    }
  }

  private async look() {
    const { client, at } = this.setup;
    const latest = await client.getBlockNumber({ cacheTime: 0 });
    if (latest < this.next) return;
    const from = this.next - OVERLAP > at.since ? this.next - OVERLAP : at.since;
    const logs = await eventsBetween(from, latest, (fromBlock, toBlock) => client.getLogs({ address: at.postern, fromBlock, toBlock }));
    for (const { eventName, args } of parseEventLogs({ abi: posternAbi, logs })) {
      if (eventName === 'Opened') this.doors.set(args.owner, args.zcashAddress);
      if (eventName === 'Closed') this.doors.delete(args.owner);
    }
    this.next = latest + 1n;
  }

  /** How much of a token may move now: what is there, within the approval and what is left of today's limit. */
  private async job(owner: Address, zcashAddress: string, dollar: Deployment['dollars'][number]) {
    const { client, at, sender, largest } = this.setup;
    const [balance, allowed, rules] = await Promise.all([
      client.readContract({ address: dollar.address, abi: dollarAbi, functionName: 'balanceOf', args: [owner] }),
      client.readContract({ address: dollar.address, abi: dollarAbi, functionName: 'allowance', args: [owner, at.postern] }),
      rulesOf(client, at.postern, owner),
    ]);
    const mine = isAddressEqual(rules.keeper, zeroAddress) || isAddressEqual(rules.keeper, sender.address);
    const amounts = [balance, allowed, rules.dailyCap - rules.used, largest * DOLLAR];
    return { owner, zcashAddress, dollar, maxCostBps: rules.maxCostBps, amount: mine && rules.open ? amounts.reduce((a, b) => (b < a ? b : a)) : 0n };
  }

  private async move({ owner, zcashAddress, dollar, amount, maxCostBps }: Awaited<ReturnType<Mover['job']>>) {
    const { client, sender, at, quotes, say } = this.setup;
    const quote = await askForQuote(quotes, { from: dollar.id, amount, owner, zcashAddress, maxCostBps });
    const call = { address: at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, dollar.address)] } as const;
    // Asking first costs nothing, and says why the contract would refuse.
    await client.simulateContract({ ...call, account: sender.address });
    say?.(`${quote.quote.amountInFormatted} ${dollar.name} of ${owner} went through in ${await sender.write(call)}`);
  }
}
