import { createWalletClient, decodeFunctionData, formatEther, isAddressEqual, maxUint256, parseEther, zeroAddress, type Hex, type PublicClient, type Transport } from 'viem';
import { askForReturn, type forContract } from '../../app/src/lib/near.ts';
import { newestText, openWith } from '../../app/src/lib/record.ts';
import { bscTestnet, dollarAbi, ENOUGH, historyOf, posternAbi, rulesOf, type Deployment } from '../../app/src/lib/testnet.ts';
import { read, textOf, write, type Claim, type In, type Proof } from '../../app/src/proof.ts';
import type { Keys } from './keys.ts';
import { sender as from, type Sender } from './send.ts';
import { GAS, type Settler } from './settle.ts';
import type { Zcash } from './zcash.ts';

/** What someone pays the wallet, and what comes back to a new one. The rest covers the fees. */
const IN = parseEther('15');
const OUT = parseEther('10');
/** What the desk must have in ZEC, so that a trip never takes the last of it from a visitor. */
const SPARE = 5_000_000;
/** What stays with the wallet that makes the trips. It has to cover the fee of a transaction with many parts. */
const STAYS = 100_000;
const HOUR = 36e5;

interface Setup {
  client: PublicClient;
  transport: Transport;
  sender: Sender;
  at: Deployment;
  settler: Pick<Settler, 'out' | 'payout'>;
  zcash: Pick<Zcash, 'fresh' | 'balance' | 'send'>;
  keys: Keys;
  /** where quotes come from */
  quotes: string;
  say?: (line: string) => void;
  /** how long to wait before looking again */
  pause?: number;
}

/**
 * Makes one whole trip with the desk's own test money, the way anyone would: someone pays a known
 * address, the contract moves it, the ZEC arrives, and part of it comes back to a new wallet. Then
 * both addresses sign a proof of it, which stays on the chain for anyone to check.
 *
 * It shows that everything works, and what it looks like to someone who is shown both ends.
 */
export class Walker {
  private readonly setup: Setup;
  private readonly own: Sender;

  constructor(setup: Setup) {
    this.setup = setup;
    this.own = from(setup.client, createWalletClient({ account: setup.keys.walker, chain: bscTestnet, transport: setup.transport }));
  }

  /** The proof of the last trip. The desk keeps nothing, so it is read from the chain. */
  async last(): Promise<Proof | null> {
    const { client, at, keys } = this.setup;
    return read((await newestText(client, at.postern, keys.walker.address)) ?? '');
  }

  async walk(): Promise<Proof | null> {
    const { client, sender, at, settler, zcash, keys, quotes, say } = this.setup;
    const { own } = this;
    const [{ address: token, id, name }] = at.dollars;
    const usdt = { address: token, abi: dollarAbi } as const;
    const known = keys.walker.address;
    if ((await zcash.balance()).spendable < SPARE) return null;
    // What was left over last time goes back to the desk, so a trip costs hardly more than its fees.
    const left = (await zcash.balance('walker')).spendable - STAYS;
    if (left > STAYS) await zcash.send([{ to: await zcash.fresh(), zatoshis: left, memo: 'Left over from a trip' }], 'walker').catch(() => {});

    if ((await client.getBalance({ address: known })) < ENOUGH) await sender.pay(known, GAS);
    if ((await client.readContract({ ...usdt, functionName: 'allowance', args: [known, at.postern] })) < maxUint256 / 2n) await own.write({ ...usdt, functionName: 'approve', args: [at.postern, maxUint256] });
    if (!(await rulesOf(client, at.postern, known)).open) await this.open('');

    // Someone pays. From here on nobody helps: the mover and the settler treat this door like any other.
    const { last } = await rulesOf(client, at.postern, known);
    await sender.write({ ...usdt, functionName: 'transfer', args: [known, IN] });
    const moved = await this.until('the contract to move it', () => this.moveAfter(last));
    const { txid } = await this.until('the ZEC to be paid', async () => settler.out.get(moved.deposit));
    const before = moved.zatoshis;
    await this.until('the ZEC to arrive', async () => (settler.out.get(moved.deposit)?.mined && (await zcash.balance('walker')).spendable >= before) || null);

    // Part of it comes back, to a wallet that has never been used.
    const wallet = keys.fresh(moved.deposit);
    const quote = await askForReturn(quotes, { to: id, amount: OUT, owner: wallet.address, zcashAddress: await zcash.fresh('walker') });
    const { depositAddress, depositMemo, amountIn } = quote.quote;
    const paid = await zcash.send([{ to: depositAddress, zatoshis: Number(amountIn), memo: depositMemo! }], 'walker');
    const { hash } = await this.until('the dollars to come back', () => settler.payout(depositMemo!));

    const claim: Claim = {
      reader: 'the visitors of this site',
      made: Date.now(),
      known,
      wallet: wallet.address,
      ins: [{ ...moved.in, token: name, zcash: txid }],
      outs: [{ tx: hash!, token: name, quote, zcash: paid }],
    };
    const message = textOf(claim);
    const proof: Proof = { ...claim, signed: { known: await keys.walker.signMessage({ message }), wallet: await wallet.signMessage({ message }) } };
    await this.open(write(proof));
    say?.(`made a trip of its own: ${moved.in.tx} on BNB testnet, ${txid} and ${paid} on Zcash testnet, ${hash} on BNB testnet`);
    return proof;
  }

  /** Opens the door for the next trip, to a new Zcash address, and leaves a text behind it. */
  private async open(text: string) {
    const { at, zcash } = this.setup;
    await this.own.call(at.postern, openWith([await zcash.fresh('walker'), zeroAddress, 300, parseEther('100')], text));
  }

  /** The first move after this block, once there is one. */
  private async moveAfter(block: bigint): Promise<{ deposit: Hex; zatoshis: number; in: Omit<In, 'token'> } | null> {
    const { client, at, keys } = this.setup;
    const { last } = await rulesOf(client, at.postern, keys.walker.address);
    if (last <= block) return null;
    const { value } = await historyOf(client, at.postern, keys.walker.address, last).next();
    const event = value!.events.find((e) => e.eventName === 'Moved');
    if (event?.eventName !== 'Moved' || !isAddressEqual(event.args.token, at.dollars[0].address)) return null;
    const { input } = await client.getTransaction({ hash: event.transactionHash });
    const quote = decodeFunctionData({ abi: posternAbi, data: input }).args![0] as ReturnType<typeof forContract>;
    const zatoshis = Number(quote.amountOut);
    return {
      deposit: event.args.depositAddress,
      zatoshis,
      in: { tx: event.transactionHash, usd: Number(formatEther(event.args.amount)), zec: zatoshis / 1e8, at: Date.parse(quote.timestamp) },
    };
  }

  private async until<T>(what: string, look: () => Promise<T | null | undefined>): Promise<T> {
    for (const end = Date.now() + HOUR; Date.now() < end; ) {
      // A node that is busy may answer next time.
      const found = await look().catch(() => null);
      if (found) return found;
      await new Promise((done) => setTimeout(done, this.setup.pause ?? 20_000));
    }
    throw new Error(`waited an hour for ${what}`);
  }
}
