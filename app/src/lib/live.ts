import {
  BaseError,
  ContractFunctionRevertedError,
  createWalletClient,
  custom,
  decodeFunctionData,
  formatUnits,
  getAbiItem,
  isAddressEqual,
  maxUint256,
  parseEther,
  parseUnits,
  sha256,
  toBytes,
  zeroAddress,
  type Abi,
  type Address,
  type EIP1193Provider,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { total, type Book, type Payment, type Rules, type Wallet } from '../book';
import type { Part } from '../plan';
import { askForQuote, askForReturn, forContract, signedText, ZEC, type SignedQuote } from './near.ts';
import { DESK, testNetwork } from './network';
import { connectNoir, type Noir } from './noir';
import { bscTestnet, connect, deployment, dollarAbi, eventsBetween, historyOf, OTHER_NODES, posternAbi, rulesOf, signatureAbi, type Deployment } from './testnet.ts';
import type { Found } from './wallets';

/** How far back to look for who paid, which is about five hours on BNB Chain. */
const LOOK = 40_000n;
/** Enough BNB for the first signatures. */
const GAS = parseEther('0.0003');
const CENT = parseUnits('0.01', 18);
const FIRST: Rules = { open: false, perDay: 500, cost: 3, auto: true, to: '' };

export interface Task {
  word: string;
  at: number;
  of: number;
}

type Dollar = Deployment['dollars'][number];
interface Held extends Dollar {
  balance: bigint;
  allowed: bigint;
}
interface Call {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}

const usd = (units: bigint) => Number(formatUnits(units, 18));

/** The desk stands in for NEAR on the test networks. If it is asleep, the first question wakes it up. */
async function desk<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(DESK + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
    throw new Error('The test desk does not answer. Try again in a minute.');
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.message);
  return answer;
}

/** Asks a wallet for its address. Without `ask` it only looks whether the wallet said yes before. */
export const start = plainly(async (found: Found, ask: boolean): Promise<Live | null> => {
  const [owner] = await found.provider.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' });
  if (!owner) return null;
  const client = connect();
  const at = await deployment(client, testNetwork() as Address);
  const live = new Live(found, owner, client, createWalletClient({ account: owner, chain: bscTestnet, transport: custom(found.provider) }), at);
  live.noir = await connectNoir(false);
  return live;
});

/** One owner's door on BNB testnet, read from the chain and changed through the owner's wallet. */
export class Live {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly provider: EIP1193Provider;

  /** what went through, newest first, and the block of the last event in there */
  private gone: Payment[] = [];
  private last = 0n;
  /** what is still in front of the door, and the state it was worked out for */
  private here: Payment[] = [];
  private hereFor = '';
  private held: Held[] = [];
  private to = '';
  private zec = 0;
  private priced = 0;
  private asking = false;
  /** the owner's Zcash wallet, if it is one the page can talk to */
  noir: Noir | null = null;
  /** the ZEC in it at the last look, and the payments that have shown up in there */
  private shielded: number | null = null;
  private gained = 0;
  private readonly landed = new Set<string>();
  /** payouts the desk has made, by the memo they were asked for with */
  private readonly paidOut = new Map<string, string>();
  private readonly apart = connect(OTHER_NODES);

  constructor(
    { id, name, icon, provider }: Found,
    readonly owner: Address,
    private readonly client: PublicClient,
    private readonly wallet: WalletClient,
    private readonly at: Deployment,
  ) {
    [this.id, this.name, this.icon, this.provider] = [id, name, icon, provider];
  }

  /** Reads this address from the chain, and returns what that changes on the page. */
  async read(book: Book): Promise<(b: Book) => Book> {
    const { client, at, owner } = this;
    const [rules, held, others, block] = await Promise.all([
      rulesOf(client, at.postern, owner),
      Promise.all(at.dollars.map(this.hold)),
      Promise.all(book.wallets.map(this.holdings)),
      client.getBlockNumber({ cacheTime: 0 }),
    ]);
    this.held = held;
    if (rules.last !== this.last) await this.catchUp(rules.last);
    await Promise.all([this.lookOut(block), this.lookIn()]);
    // The desk may be slow or asleep. What it says is for the next time.
    void this.askDesk(book.wallets.flatMap((w) => w.coming));

    const { zec, to, paidOut } = this;
    const [arrived, arriving] = [true, false].map((yes) => this.gone.filter((p) => this.landed.has(p.id) === yes).reduce((n, p) => n + p.trip!.zec, 0) * zec);
    const payments = [...this.here, ...this.gone];
    const door: Rules = rules.last === 0n ? FIRST : { open: rules.open, perDay: usd(rules.dailyCap), cost: rules.maxCostBps / 100, auto: !isAddressEqual(rules.keeper, owner), to };
    return (b) => {
      const wallets = b.wallets.map((w, i): Wallet => {
        const paid = (p: Part) => paidOut.has(p.left?.memo ?? '');
        const done = w.coming.filter(paid).map((p) => ({ ...p, came: paidOut.get(p.left!.memo) }));
        const coming = w.coming.filter((p) => !paid(p));
        // Money can be there before the desk says so. Until then it counts as on its way, and not twice.
        const early = Math.min(total(coming.filter((p) => p.left)), Math.max(0, others[i] - w.usd - total(done)));
        return { ...w, usd: others[i] - early, coming, came: [...done, ...w.came] };
      });
      // What is planned but has not left yet is still in the wallet. It is counted where it is going.
      const planned = total(wallets.flatMap((w) => w.coming.filter((p) => !p.left)));
      const balance = Math.max(0, (this.shielded === null ? arrived : this.shielded * zec) - planned);
      return { ...b, address: owner, outside: held.reduce((n, d) => n + usd(d.balance), 0), balance, arriving, payments, wallets, zec, used: usd(rules.used), door };
    };
  }

  /** The test dollars in one of the owner's other wallets, or what was there before if the node does not answer. */
  private holdings = async ({ address, usd: before }: Wallet) => {
    const read = (d: Dollar) => this.apart.readContract({ address: d.address, abi: dollarAbi, functionName: 'balanceOf', args: [address as Address] });
    return Promise.all(this.at.dollars.map(read)).then((all) => all.reduce((n, units) => n + usd(units), 0), () => before);
  };

  private hold = async (dollar: Dollar): Promise<Held> => {
    const token = { address: dollar.address, abi: dollarAbi } as const;
    const [balance, allowed] = await Promise.all([
      this.client.readContract({ ...token, functionName: 'balanceOf', args: [this.owner] }),
      this.client.readContract({ ...token, functionName: 'allowance', args: [this.owner, this.at.postern] }),
    ]);
    return { ...dollar, balance, allowed };
  };

  /** Reads the events that are new since last time, from the newest one back. */
  private async catchUp(last: bigint) {
    const { client, at, owner } = this;
    const fresh = [];
    for await (const event of historyOf(client, at.postern, owner, last)) {
      if (event.blockNumber <= this.last) break;
      fresh.push(event);
    }
    const moves = await Promise.all(
      fresh.map(async (event): Promise<Payment[]> => {
        if (event.eventName !== 'Moved') return [];
        const { token, amount, depositAddress, previous } = event.args;
        const { address, name } = at.dollars.find((d) => isAddressEqual(d.address, token))!;
        const [{ input }, [paid]] = await Promise.all([client.getTransaction({ hash: event.transactionHash }), this.paid(address, previous, event.blockNumber)]);
        const quote = decodeFunctionData({ abi: posternAbi, data: input }).args![0] as ReturnType<typeof forContract>;
        const time = Date.parse(quote.timestamp);
        const zec = Number(quote.amountOut) / 1e8;
        this.zec ||= Number(quote.amountOutUsd) / zec;
        return [{ id: depositAddress, usd: usd(amount), token: name, from: paid?.args.from, at: time, gone: time, trip: { bnb: event.transactionHash, zec } }];
      }),
    );
    const opened = fresh.find((e) => e.eventName === 'Opened');
    if (opened?.eventName === 'Opened') this.to = opened.args.zcashAddress;
    this.gone = [...moves.flat(), ...this.gone];
    this.last = last;
  }

  /** The payments of one token that reached the owner between two blocks, newest first. */
  private async paid(token: Address, from: bigint, to: bigint) {
    const start = [from, to - LOOK, 0n].reduce((a, b) => (b > a ? b : a));
    const event = getAbiItem({ abi: dollarAbi, name: 'Transfer' });
    const logs = await eventsBetween(start, to, (fromBlock, toBlock) => this.client.getLogs({ address: token, event, args: { to: this.owner }, fromBlock, toBlock, strict: true }));
    return logs.reverse();
  }

  /** What is in front of the door. The oldest money leaves first, so what is left is from the newest payments. */
  private async lookOut(block: bigint) {
    const state = `${this.last} ${this.held.map((d) => d.balance)}`;
    if (state === this.hereFor) return;
    const lists = await Promise.all(
      this.held.map(async ({ address, name, balance }): Promise<Payment[]> => {
        let left = balance;
        const list: Payment[] = [];
        for (const log of left < CENT ? [] : await this.paid(address, this.last, block)) {
          const amount = log.args.value < left ? log.args.value : left;
          if (amount < CENT) break;
          left -= amount;
          const at = log.blockTimestamp ? Number(log.blockTimestamp) * 1000 : Date.now() - Number(block - log.blockNumber) * 450;
          list.push({ id: `${log.transactionHash} ${log.logIndex}`, usd: usd(amount), token: name, from: log.args.from, at });
        }
        if (left >= CENT) list.push({ id: `${name} before`, usd: usd(left), token: name, at: 0 });
        return list;
      }),
    );
    this.here = lists.flat().sort((a, b) => b.at - a.at);
    this.hereFor = state;
  }

  /** Which payments have landed on the private side. Noir knows best. Without it, the desk's word counts. */
  private async lookIn() {
    const before = this.shielded;
    this.shielded = (await this.noir?.balance()) ?? null;
    if (before !== null && this.shielded !== null) this.gained += Math.max(0, this.shielded - before);
    for (const { id, gone, trip } of this.gone.filter((p) => !this.landed.has(p.id)).reverse()) {
      const seen = this.gained >= trip!.zec * 0.999;
      if (seen) this.gained -= trip!.zec;
      // What came before the page was opened, or a while ago, is in the balance already.
      if (seen || (trip!.done && (before === null || Date.now() - gone! > 5 * 60_000))) this.landed.add(id);
      trip!.done ||= seen;
    }
  }

  /** What one ZEC costs, and how far the swaps have got, both ways. */
  private async askDesk(parts: Part[]) {
    if (this.asking) return;
    this.asking = true;
    const status = async (query: Record<string, string>) => {
      const { status, swapDetails } = await desk<{ status: string; swapDetails: { destinationChainTxHashes: { hash: string }[] } }>(`/v0/status?${new URLSearchParams(query)}`);
      return { done: status === 'SUCCESS', hash: swapDetails.destinationChainTxHashes[0]?.hash };
    };
    const price = async () => {
      if (Date.now() - this.priced < 60_000) return;
      const tokens = await desk<{ assetId: string; price: number }[]>('/v0/tokens');
      this.zec = tokens.find((t) => t.assetId === ZEC)?.price ?? this.zec;
      this.priced = Date.now();
    };
    await Promise.allSettled([
      price(),
      ...this.gone.slice(0, 30).map(async ({ id, trip }) => {
        if (trip!.zcash && trip!.done) return;
        const { done, hash } = await status({ depositAddress: id });
        trip!.zcash = hash;
        trip!.done ||= done;
      }),
      ...parts.map(async ({ left }) => {
        if (!left) return;
        const { done, hash } = await status({ depositAddress: 'zcash', depositMemo: left.memo });
        if (done) this.paidOut.set(left.memo, hash);
      }),
    ]);
    this.asking = false;
  }

  /** The desk pays the address, so there is something to see. */
  pay = plainly(() => desk('/pay', { to: this.owner }));

  /** Signs what is still missing, one after the other: the network, the two approvals and the door itself. */
  open = plainly(async ({ open, to, auto, cost, perDay }: Rules, tell: (task: Task) => void) => {
    const { at, name, owner } = this;
    this.held = await Promise.all(at.dollars.map(this.hold));
    const steps = this.held
      .filter((d) => d.allowed < maxUint256 / 2n)
      .map((d) => ({ word: `Approve ${d.name} in ${name}`, run: () => this.write({ address: d.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, maxUint256] }) }));
    steps.push({
      word: open ? `Sign the new rules in ${name}` : `Open the door in ${name}`,
      run: () => this.write({ address: at.postern, abi: posternAbi, functionName: 'open', args: [to, auto ? zeroAddress : owner, cost * 100, parseUnits(String(perDay), 18)] }),
    });
    if ((await this.wallet.getChainId()) !== bscTestnet.id) steps.unshift({ word: `Switch ${name} to BNB testnet`, run: () => this.toTestnet() });

    tell({ word: 'Getting test BNB for gas', at: 0, of: steps.length });
    await this.fuel();
    for (const [i, { word, run }] of steps.entries()) {
      tell({ word, at: i, of: steps.length });
      await run();
    }
  });

  close = plainly(async (tell: (task: Task) => void) => {
    tell({ word: `Shut the door in ${this.name}`, at: 0, of: 1 });
    await this.toTestnet();
    await this.write({ address: this.at.postern, abi: posternAbi, functionName: 'close' });
  });

  /** Lets one payment through by hand. The owner sends the same move the desk would. */
  pass = plainly(async ({ token, usd }: Payment, { to, cost }: Rules) => {
    const { id, address, balance } = this.held.find((d) => d.name === token)!;
    const amount = parseUnits(usd.toFixed(18), 18);
    const quote = await askForQuote(DESK, { from: id, amount: amount < balance ? amount : balance, owner: this.owner, zcashAddress: to, maxCostBps: cost * 100 });
    await this.toTestnet();
    await this.write({ address: this.at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, address)] });
  });

  /** Asks Noir for its Zcash side. */
  useNoir = plainly(async () => {
    this.noir = await connectNoir(true);
    return this.noir!.address;
  });

  /** Pays for one part in ZEC. The memo tells the desk what to pay out, and to whom. */
  payOut = plainly(async ({ address, holds }: Wallet, { usd }: Part) => {
    const { at } = this;
    const noir = (this.noir ??= await connectNoir(true));
    if (!noir) throw new Error('Sending ZEC from here needs Noir Wallet.');
    const amount = parseUnits(String(usd), 18);
    const asked = { to: at.dollars.find((d) => d.name === holds)!.id, amount, owner: address as Address, zcashAddress: noir.address };
    const quote = await askForReturn(DESK, asked);
    const { recipient, destinationAsset } = quote.quoteRequest;
    if (recipient !== address || destinationAsset !== asked.to || quote.quote.amountOut !== String(amount) || !(await this.signed(quote))) throw new Error('That quote is not the one that was asked for.');
    const { depositAddress, depositMemo, amountInFormatted } = quote.quote;
    return { txid: await noir.send(depositAddress, amountInFormatted, depositMemo), memo: depositMemo! };
  });

  /** On the way back no contract stands in between, so the page checks the quote with the contract's own key. */
  private async signed(quote: SignedQuote) {
    const { client, at } = this;
    const near = await client.readContract({ address: at.postern, abi: posternAbi, functionName: 'near' });
    const { r, s } = forContract(quote, zeroAddress);
    return client.readContract({ address: near, abi: signatureAbi, functionName: 'valid', args: [sha256(toBytes(signedText(quote))), r, s] });
  }

  /** Tries the call first, so the wallet never shows one that would fail. Then waits until it is on chain. */
  private async write(call: Call) {
    const request = { ...call, account: this.owner, chain: bscTestnet };
    await this.client.simulateContract(request);
    const hash = await this.wallet.writeContract(request);
    const { status } = await this.client.waitForTransactionReceipt({ hash, pollingInterval: 700 });
    if (status !== 'success') throw new Error('BNB testnet turned that down.');
  }

  private async toTestnet() {
    if ((await this.wallet.getChainId()) === bscTestnet.id) return;
    try {
      await this.wallet.switchChain(bscTestnet);
    } catch (error) {
      if (saidNo(error)) throw error;
      // It does not know the network yet.
      await this.wallet.addChain({ chain: bscTestnet });
      await this.wallet.switchChain(bscTestnet);
    }
  }

  /** The desk gives a new wallet a little test BNB, so nobody has to find a faucet first. */
  private async fuel() {
    const has = async () => (await this.client.getBalance({ address: this.owner })) >= GAS;
    if (await has()) return;
    await desk('/gas', { to: this.owner });
    for (let i = 0; i < 20 && !(await has()); i++) await new Promise((done) => setTimeout(done, 700));
  }
}

/** Runs an action, and says in plain words what went wrong. */
function plainly<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  return (...args: A) =>
    action(...args).catch((error): never => {
      throw new Error(reason(error));
    });
}

const saidNo = (error: unknown) => {
  const code = (e: unknown) => (e as { code?: number }).code === 4001;
  return code(error) || (error instanceof BaseError && !!error.walk(code));
};

const refusals: Record<string, string> = {
  Shut: 'The door is shut.',
  Flagged: 'This address is on the sanctions list.',
  AlreadyUsed: 'That quote was used before. Try again.',
  Expired: 'That quote is too old. Try again.',
  TooExpensive: 'That swap would cost more than you allow.',
  OverDailyCap: 'That is over your daily limit.',
  NotShielded: 'That Zcash address is not a shielded one.',
};

function reason(error: unknown) {
  if (saidNo(error)) return 'You said no in the wallet.';
  if (!(error instanceof BaseError)) return error instanceof Error ? error.message : 'That did not work. Try again.';
  const refused = error.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  return refusals[refused?.data?.errorName ?? ''] ?? 'BNB testnet did not take that. Try again.';
}
