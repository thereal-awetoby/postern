import { decodeFunctionData, getAbiItem, parseEther, type Address, type Hex, type PublicClient } from 'viem';
import type { forContract } from '../../app/src/lib/near.ts';
import { dollarAbi, networkAbi, posternAbi, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Events } from './events.ts';
import type { Keys } from './keys.ts';
import { FEE, readMemo } from './quotes.ts';
import type { Sender } from './send.ts';
import type { Payment, Zcash } from './zcash.ts';

export type Shielded = Pick<Zcash, 'address' | 'sync' | 'balance' | 'send' | 'sent' | 'received'>;

interface Setup {
  client: PublicClient;
  sender: Sender;
  at: Deployment;
  events: Events;
  keys: Keys;
  zcash: Shielded;
  /** The log. It never says which payment on one chain belongs to which on the other. */
  say?: (line: string) => void;
}

/** The BNB that someone gets who opens a door, and a new wallet that only has to send dollars on. */
export const GAS = parseEther('0.0005');
export const LITTLE = parseEther('0.0001');
/** What the desk keeps for its own transactions. */
export const RESERVE = parseEther('0.002');

/** The most payments in one Zcash transaction. */
const TOGETHER = 10;

/** The memo names the BNB Chain address the money came through, so the two halves can be put together again. */
const memoFor = (deposit: Address) => `Through Postern, from ${deposit} on BNB testnet`;
const depositIn = (memo: string) => /^Through Postern, from (0x[0-9a-fA-F]{40}) /.exec(memo)?.[1] as Address | undefined;

/**
 * Pays out the other half of every swap.
 *
 * It keeps no list of its own. What was paid in ZEC is in the memos of its Zcash wallet, and what
 * was paid in dollars is on the contract. A desk that lost everything but its secret reads both
 * again and goes on without paying anyone twice.
 */
export class Settler {
  /** Zcash transactions of the desk, by the BNB Chain address the money came through */
  readonly out = new Map<Address, { txid: string; mined: boolean }>();
  /** payouts on BNB testnet, by the memo they were asked for with */
  private readonly back = new Map<string, Hex | undefined>();
  /** quotes that were paid, by the address the money came through. Null if it can not be read. */
  private readonly quotes = new Map<Address, ReturnType<typeof forContract> | null>();
  /** how often a payment in ZEC went wrong */
  private readonly trouble = new Map<Address, number>();
  /** ZEC that is not meant for anyone yet, in zatoshis. It is known once the wallet was read. */
  free?: number;
  private readonly setup: Setup;

  constructor(setup: Setup) {
    this.setup = setup;
  }

  async round() {
    const { zcash } = this.setup;
    await zcash.sync();
    for (const { memo, txid, mined } of zcash.sent()) {
      const deposit = depositIn(memo);
      if (deposit) this.out.set(deposit, { txid, mined });
    }
    await this.payDollars();
    await this.payZec();
  }

  /** From BNB Chain to ZEC. Everyone who is waiting is paid at once, as far as the ZEC goes. */
  private async payZec() {
    const { events, zcash, say } = this.setup;
    const waiting: (Payment & { deposit: Address })[] = [];
    for (const [deposit, hash] of events.moves) {
      const quote = this.out.has(deposit) ? null : await this.quote(deposit, hash);
      if (quote) waiting.push({ deposit, to: quote.recipient, zatoshis: Number(quote.amountOut), memo: memoFor(deposit) });
    }
    const { total, spendable: has } = await zcash.balance();
    this.free = total - waiting.reduce((sum, { zatoshis }) => sum + zatoshis, 0);
    if (!waiting.length) return;
    const trouble = (w: { deposit: Address }) => this.trouble.get(w.deposit) ?? 0;
    let sum = FEE;
    const now = waiting
      .sort((a, b) => trouble(a) - trouble(b))
      .slice(0, TOGETHER)
      .filter(({ zatoshis }) => (sum += zatoshis) <= has);
    if (!now.length) return say?.(`${waiting.length} waiting for ZEC, and the desk has ${has / 1e8}`);
    // The tool wants more confirmations before it pays several at once. One is always possible.
    for (const some of now.length > 1 ? [now, now.slice(0, 1)] : [now]) {
      try {
        const txid = await zcash.send(some);
        for (const { deposit } of some) this.out.set(deposit, { txid, mined: false });
        return say?.(`paid out ${some.map(({ zatoshis }) => `${zatoshis / 1e8} ZEC`).join(', ')}`);
      } catch (error) {
        // Whoever it went wrong for lets the others go first next time.
        if (some.length === 1) this.trouble.set(some[0].deposit, trouble(some[0]) + 1);
        say?.(`${some.length} waiting for ZEC: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  /** The quote is in the transaction that moved the money, and the contract has checked it. */
  private async quote(deposit: Address, hash: Hex) {
    if (this.quotes.has(deposit)) return this.quotes.get(deposit);
    // A node that does not have it may have it next time.
    const transaction = await this.setup.client.getTransaction({ hash }).catch(() => null);
    if (!transaction) return null;
    let quote = null;
    try {
      quote = decodeFunctionData({ abi: posternAbi, data: transaction.input }).args![0] as ReturnType<typeof forContract>;
    } catch {
      this.setup.say?.(`a quote came through another contract in ${hash}, where the desk can not read it`);
    }
    this.quotes.set(deposit, quote);
    return quote;
  }

  /** From ZEC to BNB Chain. The memo is the desk's own quote, so it says what to pay and to whom. */
  private async payDollars() {
    const { client, sender, at, keys, zcash, say } = this.setup;
    for (const { zatoshis, memo } of zcash.received()) {
      const quote = readMemo(memo, keys);
      if (!quote || zatoshis < quote.zatoshis || (await this.payout(memo))) continue;
      const { address } = at.dollars.find((d) => d.name === quote.token)!;
      const hash = await sender.write({ address: at.network, abi: networkAbi, functionName: 'pay', args: [address, quote.to, quote.units, keys.seal(memo)] });
      this.back.set(memo, hash);
      say?.(`paid out ${quote.dollars} ${quote.token} in ${hash}`);
      // A wallet nobody has paid gas for could not spend this.
      const [theirs, mine] = await Promise.all([client.getBalance({ address: quote.to }), client.getBalance({ address: sender.address })]);
      if (theirs < LITTLE / 2n && mine > RESERVE) await sender.pay(quote.to, LITTLE);
    }
  }

  /** The payout for a memo of this desk, if it was made. The contract knows in which block. */
  async payout(memo: string): Promise<{ hash?: Hex } | null> {
    if (this.back.has(memo)) return { hash: this.back.get(memo) };
    const { client, at, sender, keys } = this.setup;
    const block = await client.readContract({ address: at.network, abi: networkAbi, functionName: 'paidIn', args: [sender.address, keys.seal(memo)] });
    if (!block) return null;
    const { to } = readMemo(memo, keys)!;
    const event = getAbiItem({ abi: dollarAbi, name: 'Transfer' });
    // Old blocks may be gone from a node. Then it is still known that this was paid.
    const logs = await client.getLogs({ address: at.dollars.map((d) => d.address), event, args: { from: sender.address, to }, fromBlock: block, toBlock: block }).catch(() => []);
    this.back.set(memo, logs[0]?.transactionHash);
    return { hash: logs[0]?.transactionHash };
  }
}
