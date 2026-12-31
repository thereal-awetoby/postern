import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseEventLogs, type Address, type Hex, type PublicClient } from 'viem';
import { posternAbi, STRETCH, type Deployment } from '../../app/src/lib/testnet.ts';
import { why } from './why.ts';

/** Nodes can be a few blocks apart, so the newest blocks are read twice. */
const OVERLAP = 20n;
/** Every node answers for this many blocks at once, and few for more. */
const STEP = 90n;
/** How many steps to take at once. */
const TOGETHER = 6;

const least = (a: bigint, b: bigint) => (a < b ? a : b);

interface Extra {
  /** a node that answers for thousands of blocks at once */
  far?: PublicClient;
  /** where to write down what was read. If the file is lost, it is read from the chain again. */
  file?: string;
  say?: (line: string) => void;
}

/** Follows the contract, from the block it was deployed in. */
export class Events {
  /** the Zcash address behind each open door */
  readonly doors = new Map<Address, string>();
  /** the transaction of every move, by the address the money went to */
  readonly moves = new Map<Address, Hex>();
  /** the first block that was not read yet */
  next: bigint;

  private readonly client: PublicClient;
  private readonly at: Deployment;
  private readonly extra: Extra;
  /** the first block that is not in the file yet */
  private written: bigint;

  constructor(client: PublicClient, at: Deployment, extra: Extra = {}) {
    [this.client, this.at, this.extra] = [client, at, extra];
    this.next = this.written = BigInt(at.since);
    if (!extra.file) return;
    try {
      const { postern, next, doors, moves } = JSON.parse(readFileSync(extra.file, 'utf8'));
      if (postern !== at.postern) return;
      for (const [owner, zcashAddress] of doors) this.doors.set(owner, zcashAddress);
      for (const [deposit, hash] of moves) this.moves.set(deposit, hash);
      this.next = this.written = BigInt(next);
    } catch {
      // There is none yet, or it is of no use.
    }
  }

  /** Reads what is new. What was read stays read, even if the nodes stop answering half way. */
  async read() {
    const { client, at, extra } = this;
    const latest = await client.getBlockNumber({ cacheTime: 0 });
    if (latest < this.next) return;
    let { far } = extra;
    let from = this.next - OVERLAP > at.since ? this.next - OVERLAP : BigInt(at.since);
    while (from <= latest) {
      // Most of the time there is little to read. Only after a break there is more, and then the newest
      // blocks still go in steps, because a node refuses to look beyond the last block it has.
      const long = far && latest - from > 10n * STEP;
      const to = long ? least(from + STRETCH - 1n, latest - STEP) : least(from + STEP * BigInt(TOGETHER) - 1n, latest);
      try {
        this.take(long ? await this.logs(far!, from, to) : await this.steps(from, to), to);
      } catch (error) {
        if (!long) throw error;
        extra.say?.(`old blocks are read in small steps: ${why(error)}`);
        far = undefined;
        continue;
      }
      from = to + 1n;
    }
  }

  private logs = (client: PublicClient, fromBlock: bigint, toBlock: bigint) => client.getLogs({ address: this.at.postern, fromBlock, toBlock });

  private async steps(from: bigint, to: bigint) {
    const steps = [];
    for (let at = from; at <= to; at += STEP) steps.push(this.logs(this.client, at, least(at + STEP - 1n, to)));
    return (await Promise.all(steps)).flat();
  }

  private take(logs: Awaited<ReturnType<Events['steps']>>, to: bigint) {
    for (const { eventName, args, transactionHash } of parseEventLogs({ abi: posternAbi, logs })) {
      if (eventName === 'Opened') this.doors.set(args.owner, args.zcashAddress);
      if (eventName === 'Closed') this.doors.delete(args.owner);
      if (eventName === 'Moved') this.moves.set(args.depositAddress, transactionHash);
    }
    this.next = to + 1n;
    if (logs.length || this.next - this.written > 1_000n) this.write();
  }

  /** The next start goes on from here. */
  private write() {
    const { file, say } = this.extra;
    if (!file) return;
    try {
      const { postern } = this.at;
      writeFileSync(`${file}.new`, JSON.stringify({ postern, next: Number(this.next), doors: [...this.doors], moves: [...this.moves] }));
      renameSync(`${file}.new`, file);
      this.written = this.next;
    } catch (error) {
      say?.(why(error));
    }
  }
}
