import { parseEventLogs, type Address, type Hex, type PublicClient } from 'viem';
import { eventsBetween, posternAbi, type Deployment } from '../../app/src/lib/testnet.ts';

/** Nodes can be a few blocks apart, so the newest blocks are read twice. */
const OVERLAP = 20n;

/** Follows the contract, from the block it was deployed in. */
export class Events {
  /** the Zcash address behind each open door */
  readonly doors = new Map<Address, string>();
  /** the transaction of every move, by the address the money went to */
  readonly moves = new Map<Address, Hex>();
  private readonly client: PublicClient;
  private readonly at: Deployment;
  private next: bigint;

  constructor(client: PublicClient, at: Deployment) {
    this.client = client;
    this.at = at;
    this.next = BigInt(at.since);
  }

  async read() {
    const latest = await this.client.getBlockNumber({ cacheTime: 0 });
    if (latest < this.next) return;
    const from = this.next - OVERLAP > this.at.since ? this.next - OVERLAP : BigInt(this.at.since);
    const logs = await eventsBetween(from, latest, (fromBlock, toBlock) => this.client.getLogs({ address: this.at.postern, fromBlock, toBlock }));
    for (const { eventName, args, transactionHash } of parseEventLogs({ abi: posternAbi, logs })) {
      if (eventName === 'Opened') this.doors.set(args.owner, args.zcashAddress);
      if (eventName === 'Closed') this.doors.delete(args.owner);
      if (eventName === 'Moved') this.moves.set(args.depositAddress, transactionHash);
    }
    this.next = latest + 1n;
  }
}
