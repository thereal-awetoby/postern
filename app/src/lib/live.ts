import {
  BaseError,
  ContractFunctionRevertedError,
  createWalletClient,
  custom,
  decodeFunctionData,
  formatUnits,
  getAbiItem,
  getAddress,
  isAddressEqual,
  maxUint256,
  numberToHex,
  parseUnits,
  sha256,
  toBytes,
  zeroAddress,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hash,
} from 'viem';
import { empty, total, type Book, type Payment, type Rules, type Wallet } from '../book';
import { seenBefore } from '../check';
import { short } from '../money';
import type { Part } from '../plan';
import { textOf, type Claim } from '../proof';
import { askForQuote, askForReturn, forContract, signedText, ZEC, type SignedQuote } from './near.ts';
import { OTHER_NODES } from './hosts.ts';
import { inFront, type Kept } from './kept';
import { contracts, DESK } from './network';
import { getNoirWallet } from '@noir-wallet/sdk';
import { connectNoir, type Noir } from './noir';
import { apart, known } from './roads';
import { blockNow, bnbOf, bscTestnet, connect, dollarAbi, ENOUGH, eventsBetween, historyOf, posternAbi, rulesOf, signatureAbi, STRETCH, type Deployment } from './testnet.ts';
import type { Found } from './wallets';

/** How far back to look for who paid, which is about five hours on BNB Chain. */
const LOOK = 40_000n;
/** Older events are read this many at a time, so a long history does not hold up the page. */
const PART = 8;
const CENT = parseUnits('0.01', 18);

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
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The desk stands in for NEAR on the test networks. */
async function desk<T>(path: string, body?: object, road = known): Promise<T> {
  const response = await road.fetch(DESK + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch((error) => {
    throw road.state === 'down' ? error : new Error('The test desk does not answer. Try again in a minute.');
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.message);
  return answer;
}

/**
 * MetaMask lets a page use a network only with the account that was picked for it. So there both are
 * asked for at once, and a network it does not know yet is added before the account is picked.
 */
async function pick({ id, provider }: Found) {
  const picked = await provider.request({ method: 'eth_accounts' });
  if (picked.length || !id.startsWith('io.metamask')) return;
  const caveats = [{ type: 'restrictNetworkSwitching', value: [numberToHex(bscTestnet.id)] }];
  await provider
    .request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {}, 'endowment:permitted-chains': { caveats } }] })
    .catch((error) => (unlessNo(error), createWalletClient({ transport: custom(provider) }).addChain({ chain: bscTestnet })))
    .catch(unlessNo);
}

/** Asks a wallet for its address. Without `ask` it only looks whether the wallet said yes before. */
export const start = plainly(async (found: Found, ask: boolean, onYes?: () => void): Promise<Live | null> => {
  if (ask) await pick(found);
  // MetaMask gives them in small letters, and shows them with capitals like everybody else.
  const accounts = (await found.provider.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' })).map((a) => getAddress(a));
  const owner = accounts.find((a) => !inFront(a));
  if (!owner && ask && accounts.length) throw new Error(`${short(accounts[0])} is one of your private wallets. Pick ${short(inFront(accounts[0])!)} in ${found.name}.`);
  if (!owner) return null;
  onYes?.();
  const live = new Live(found, owner, await contracts());
  live.noir = await connectNoir(false);
  return live;
});

/** One owner's door on BNB testnet, read from the chain and changed through the owner's wallet. */
export class Live {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly provider: EIP1193Provider;

  /** what went through, newest first, the block of the last event in there, and where the unread ones go on */
  private gone: Payment[] = [];
  private last = 0n;
  private rest = 0n;
  /** what is still in front of the door, and the state it was worked out for */
  private here: Payment[] = [];
  private hereFor = '';
  private held: Held[] = [];
  /** approvals that were signed already, which the chain may not show yet */
  private readonly approved = new Map<Address, Hash>();
  private to = '';
  private readonly doors = new Set<string>();
  private zec = 0;
  private priced = 0;
  private asking = false;
  /** the owner's Zcash wallet, if it is one the page can talk to */
  noir: Noir | null = null;
  /** the ZEC in it at the last look, and the payments that have shown up in there */
  private shielded: number | null = null;
  /** what was sent since Noir last gave another balance. Until it does, it still counts that. */
  private away = { seen: 0, zec: 0 };
  private gained = 0;
  private readonly landed = new Set<string>();
  /** since when the desk says that a payment has arrived */
  private readonly saidDone = new Map<string, number>();
  /** payouts the desk has made, by the memo they were asked for with */
  private readonly paidOut = new Map<string, string>();
  /** the dollars in the owner's other wallets at the last look */
  private readonly others = new Map<string, number>();
  private nextLook = 0;

  private readonly client = connect(undefined, known.fetch);
  private readonly apart = connect(OTHER_NODES, apart.fetch);
  private readonly wallet;

  constructor(
    { id, name, icon, provider }: Found,
    readonly owner: Address,
    private readonly at: Deployment,
  ) {
    [this.id, this.name, this.icon, this.provider, this.zec] = [id, name, icon, provider, at.zec ?? 0];
    this.wallet = createWalletClient({ account: owner, chain: bscTestnet, transport: custom(provider) });
  }

  /** Goes on from what this browser remembers, so there is something to show and nothing old is read again. */
  resume({ book, postern, last, rest }: Kept): Book | null {
    if (postern !== this.at.postern) return null;
    [this.gone, this.last, this.rest, this.to, this.zec] = [book.payments.filter((p) => p.gone), BigInt(last), BigInt(rest), book.door.to, book.zec];
    for (const w of book.wallets) this.others.set(w.id, w.usd);
    for (const zcash of book.doors) this.doors.add(zcash);
    return book;
  }

  /** What to remember. */
  keep = (book: Book): Kept => ({ book, postern: this.at.postern, last: Number(this.last), rest: Number(this.rest) });

  /** Reads this address from the chain, and returns what that changes on the page. */
  async read(book: Book): Promise<(b: Book) => Book> {
    const { client, at, owner } = this;
    // The desk may be slow, and the other wallets have a road of their own. What they say is
    // for the next time. Only without a price there is nothing to show yet, and the chain waits.
    const priced = pause(this.zec ? 500 : 0).then(() => this.askDesk());
    void this.lookApart(book.wallets);
    const [rules, held, block] = await Promise.all([rulesOf(client, at.postern, owner), this.hold(), blockNow(client)]);
    await this.catchUp(rules.last);
    await Promise.all([this.lookOut(block), this.lookIn(), this.zec || Promise.race([priced, pause(15_000)])]);

    const { zec, to, paidOut, others } = this;
    const [arrived, arriving] = [true, false].map((yes) => this.gone.filter((p) => this.landed.has(p.id) === yes).reduce((n, p) => n + p.trip!.zec, 0) * zec);
    // Noir can take minutes to look for new ZEC by itself. It looks at once when its owner opens it.
    const quiet = (p: Payment) => this.landed.has(p.id) || Date.now() - (this.saidDone.get(p.id) ?? Infinity) > 20_000;
    const unseen = this.shielded !== null && this.gone.every(quiet);
    const payments = [...this.here, ...this.gone];
    const door: Rules = rules.last === 0n ? empty.door : { open: rules.open, perDay: usd(rules.dailyCap), cost: rules.maxCostBps / 100, auto: !isAddressEqual(rules.keeper, owner), to };
    return (b) => {
      const wallets = b.wallets.map((w): Wallet => {
        const usd = others.get(w.id) ?? w.usd;
        const paid = (p: Part) => paidOut.has(p.left?.memo ?? '');
        const done = w.coming.filter(paid).map((p) => ({ ...p, came: paidOut.get(p.left!.memo) }));
        const coming = w.coming.filter((p) => !paid(p));
        // Money can be there before the desk says so. Until then it counts as on its way, and not twice.
        const early = Math.min(total(coming.filter((p) => p.left)), Math.max(0, usd - w.usd - total(done)));
        return { ...w, usd: usd - early, coming, came: [...done, ...w.came] };
      });
      // What is planned but has not left yet is still in the wallet. It is counted where it is going.
      const planned = total(wallets.flatMap((w) => w.coming.filter((p) => !p.left)));
      // While Noir is locked, it is what came in without what this page has sent on.
      const spent = wallets.flatMap((w) => [...w.came, ...w.coming]).reduce((n, p) => n + Number(p.left?.quote?.quote.amountInFormatted ?? 0), 0);
      const balance = Math.max(0, (this.shielded === null ? arrived - spent * zec : this.shielded * zec) - planned);
      return { ...b, address: owner, outside: held.reduce((n, d) => n + usd(d.balance), 0), balance, arriving, unseen, payments, wallets, zec, used: usd(rules.used), door, doors: [...this.doors] };
    };
  }

  /**
   * The test dollars in the owner's other wallets, and the payouts on their way there. This keeps a
   * clock of its own. If it always asked together with the rest, the times would give away that both
   * belong to one owner.
   */
  private async lookApart(wallets: Wallet[]) {
    if (Date.now() < this.nextLook) return;
    this.nextLook = Infinity;
    await pause(4000 * Math.random());
    const read = (address: string, d: Dollar) => this.apart.readContract({ address: d.address, abi: dollarAbi, functionName: 'balanceOf', args: [address as Address] });
    const coming = wallets.flatMap((w) => w.coming).filter((p) => p.left);
    // What does not answer changes nothing.
    await Promise.allSettled([
      ...wallets.map(async ({ id, address }) => this.others.set(id, (await Promise.all(this.at.dollars.map((d) => read(address, d)))).reduce((n, units) => n + usd(units), 0))),
      ...coming.map(async ({ left }) => {
        const { done, hash } = await this.status({ depositAddress: 'zcash', depositMemo: left!.memo }, apart);
        if (done) this.paidOut.set(left!.memo, hash);
      }),
    ]);
    this.nextLook = Date.now() + (coming.length ? 4000 : 15_000) * (1 + Math.random());
  }

  /** Whether a wallet has a past: it has sent something, or someone has given it BNB. */
  async usedBefore(address: Address) {
    const [sent, holds] = await Promise.all([this.apart.getTransactionCount({ address }), bnbOf(this.apart, address)]);
    return sent > 0 || holds > 0n;
  }

  /** What the owner has of each dollar, and lets the contract move. */
  private async hold() {
    const read = async (dollar: Dollar): Promise<Held> => {
      const token = { address: dollar.address, abi: dollarAbi } as const;
      const [balance, allowed] = await Promise.all([
        this.client.readContract({ ...token, functionName: 'balanceOf', args: [this.owner] }),
        this.client.readContract({ ...token, functionName: 'allowance', args: [this.owner, this.at.postern] }),
      ]);
      return { ...dollar, balance, allowed };
    };
    return (this.held = await Promise.all(this.at.dollars.map(read)));
  }

  /** Reads the events that are new since last time. If there are none, it reads a few more of the old ones. */
  private async catchUp(last: bigint) {
    const { client, at, owner } = this;
    const older = last === this.last;
    const until = older ? 0n : this.last;
    let rest = older ? this.rest : last;
    const fresh = [];
    for await (const { events, before } of historyOf(client, at.postern, owner, rest)) {
      fresh.push(...events);
      rest = before;
      if (rest <= until || fresh.length >= PART) break;
    }
    if (!fresh.length) return;
    const newest = fresh.find((e) => e.eventName !== 'Closed');
    let to = newest?.eventName === 'Opened' ? newest.args.zcashAddress : '';
    for (const e of fresh) if (e.eventName === 'Opened') this.doors.add(e.args.zcashAddress);
    const moves = await Promise.all(
      fresh.map(async (event): Promise<Payment[]> => {
        if (event.eventName !== 'Moved') return [];
        const { token, amount, depositAddress, previous } = event.args;
        const { address, name } = at.dollars.find((d) => isAddressEqual(d.address, token))!;
        // Who paid is good to know, but the page can do without.
        const paying = this.paid(address, previous, event.blockNumber).next();
        const [{ input }, paid] = await Promise.all([client.getTransaction({ hash: event.transactionHash }), paying.then((log) => log.value?.args.from).catch(() => undefined)]);
        const quote = decodeFunctionData({ abi: posternAbi, data: input }).args![0] as ReturnType<typeof forContract>;
        if (event === newest) to = quote.recipient;
        const time = Date.parse(quote.timestamp);
        const zec = Number(quote.amountOut) / 1e8;
        this.zec ||= Number(quote.amountOutUsd) / zec;
        return [{ id: depositAddress, usd: usd(amount), token: name, from: paid, at: time, gone: time, trip: { bnb: event.transactionHash, zec } }];
      }),
    );
    // With a gap to what was known, everything older is read again.
    const joins = older || rest <= until;
    this.gone = older ? [...this.gone, ...moves.flat()] : [...moves.flat(), ...(joins ? this.gone : [])];
    if (older || !joins) this.rest = rest;
    if (to && (!older || !this.to)) this.to = to;
    this.last = last;
  }

  /** The payments of one token that reached the owner between two blocks, newest first. It looks no further back than it has to. */
  private async *paid(token: Address, from: bigint, to: bigint) {
    const start = [from, to - LOOK, 0n].reduce((a, b) => (b > a ? b : a));
    const event = getAbiItem({ abi: dollarAbi, name: 'Transfer' });
    // Most of them are a few blocks old, and every node answers for a hundred.
    for (let end = to, size = 100n; end >= start; end -= size, size = STRETCH) {
      const at = end - size + 1n;
      const logs = await eventsBetween(at > start ? at : start, end, (fromBlock, toBlock) => this.client.getLogs({ address: token, event, args: { to: this.owner }, fromBlock, toBlock, strict: true }));
      yield* logs.reverse();
    }
  }

  /** What is in front of the door. The oldest money leaves first, so what is left is from the newest payments. */
  private async lookOut(block: bigint) {
    const state = `${this.last} ${this.held.map((d) => d.balance)}`;
    if (state === this.hereFor) return;
    let sure = true;
    const lists = await Promise.all(
      this.held.map(async ({ address, name, balance }): Promise<Payment[]> => {
        let left = balance;
        const list: Payment[] = [];
        try {
          if (left >= CENT)
            for await (const log of this.paid(address, this.last, block)) {
              const amount = log.args.value < left ? log.args.value : left;
              if (amount < CENT) continue;
              left -= amount;
              const at = log.blockTimestamp ? Number(log.blockTimestamp) * 1000 : Date.now() - Number(block - log.blockNumber) * 450;
              list.push({ id: `${log.transactionHash} ${log.logIndex}`, usd: usd(amount), token: name, from: log.args.from, at });
              if (left < CENT) break;
            }
        } catch {
          // Without the events it is still known how much there is, only not from whom.
          sure = false;
        }
        if (left >= CENT) list.push({ id: `${name} before`, usd: usd(left), token: name, at: 0 });
        return list;
      }),
    );
    this.here = lists.flat().sort((a, b) => b.at - a.at);
    if (sure) this.hereFor = state;
  }

  /** Which payments have landed on the private side. Noir knows best. Without it, the desk's word counts. */
  private async lookIn() {
    const before = this.shielded;
    const seen = (await this.noir?.balance()) ?? null;
    if (seen !== null && seen !== this.away.seen) this.away = { seen, zec: 0 };
    this.shielded = seen && Math.max(0, seen - this.away.zec);
    if (before !== null && this.shielded !== null) this.gained += Math.max(0, this.shielded - before);
    for (const { id, gone, trip } of this.gone.filter((p) => !this.landed.has(p.id)).reverse()) {
      const seen = this.gained >= trip!.zec * 0.999;
      if (seen) this.gained -= trip!.zec;
      // What came before the page was opened, or a while ago, is in the balance already.
      if (seen || (trip!.done && (before === null || Date.now() - gone! > 5 * 60_000))) this.landed.add(id);
      trip!.done ||= seen;
      if (trip!.done && !this.saidDone.has(id)) this.saidDone.set(id, Date.now());
    }
  }

  /** What one ZEC costs, and how far the swaps on the way in have got. */
  private async askDesk() {
    if (this.asking) return;
    this.asking = true;
    const price = async () => {
      if (Date.now() - this.priced < 60_000) return;
      const tokens = await desk<{ assetId: string; price: number }[]>('/v0/tokens');
      this.zec = tokens.find((t) => t.assetId === ZEC)?.price ?? this.zec;
      this.priced = Date.now();
    };
    const underway = this.gone.filter(({ trip }) => !trip!.zcash || !trip!.done);
    await Promise.allSettled([
      price(),
      ...underway.slice(0, 4).map(async ({ id, trip }) => {
        const { done, hash } = await this.status({ depositAddress: id }, known);
        trip!.zcash = hash;
        trip!.done ||= done;
      }),
    ]);
    this.asking = false;
  }

  private async status(query: Record<string, string>, road: typeof known) {
    const { status, swapDetails } = await desk<{ status: string; swapDetails: { destinationChainTxHashes: { hash: string }[] } }>(`/v0/status?${new URLSearchParams(query)}`, undefined, road);
    return { done: status === 'SUCCESS', hash: swapDetails.destinationChainTxHashes[0]?.hash };
  }

  /** The desk pays the address, so there is something to see. */
  pay = plainly(() => desk('/pay', { to: this.owner }));

  /** Signs what is still missing, one after the other: the network, the two approvals and the door itself. */
  open = plainly(async ({ open, to, auto, cost, perDay }: Rules, tell: (task: Task) => void) => {
    const { at, name, owner, approved } = this;
    tell({ word: 'Getting ready', at: 0, of: 1 });
    const [held] = await Promise.all([this.hold(), this.fuel()]);
    const missing = held.filter((d) => d.allowed < maxUint256 / 2n && !approved.has(d.address));
    const of = missing.length + 1;
    const rules: Call = { address: at.postern, abi: posternAbi, functionName: 'open', args: [to, auto ? zeroAddress : owner, cost * 100, parseUnits(String(perDay), 18)] };
    // Tried first, so the wallet never shows a call that would fail.
    await Promise.all([this.try(rules), this.toTestnet(() => tell({ word: `Switch ${name} to BNB testnet`, at: 0, of }))]);
    for (const [i, dollar] of missing.entries()) {
      tell({ word: `Approve ${dollar.name} in ${name}`, at: i, of });
      const approve: Call = { address: dollar.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, maxUint256] };
      approved.set(dollar.address, await this.allowed(() => this.wallet.writeContract(this.mine(approve))));
    }
    tell({ word: open ? `Sign the new rules in ${name}` : `Open the door in ${name}`, at: of - 1, of });
    const opened = await this.allowed(() => this.wallet.writeContract(this.mine(rules)));
    tell({ word: 'Waiting for BNB testnet', at: of, of });
    await Promise.all([...approved.values(), opened].map(this.onChain)).finally(() => approved.clear());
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
    const quote = await askForQuote(DESK, { from: id, amount: amount < balance ? amount : balance, owner: this.owner, zcashAddress: to, maxCostBps: cost * 100 }, known.fetch);
    await this.toTestnet();
    await this.write({ address: this.at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, address)] });
  });

  /** Asks Noir for its Zcash side, to put it on the door. */
  useNoir = plainly(async (book: Book) => {
    const { address } = (this.noir = (await connectNoir(true))!);
    if (seenBefore(address, book) === 'wallet') throw new Error('Noir shows an address that took part in a payout. Make a new one there first.');
    return address;
  });

  /** What Noir's address was seen next to before, if that rules it out for payouts to this wallet. */
  async seenBefore(book: Book, to: string) {
    const noir = await connectNoir(false).catch(() => null);
    return noir && seenBefore(noir.address, book, to);
  }

  /** Pays for one part in ZEC. The memo tells the desk what to pay out, and to whom. */
  payOut = plainly(async ({ id, address, holds }: Wallet, { usd }: Part, book: Book) => {
    const { at } = this;
    // The owner may have made a new address since the last time.
    const noir = (this.noir = (await connectNoir(false)) ?? (await connectNoir(true)));
    if (!noir) throw new Error('Sending ZEC from here needs Noir Wallet.');
    if (seenBefore(noir.address, book, id)) throw new Error('Noir needs a new address first. The send page says how.');
    const amount = parseUnits(String(usd), 18);
    const asked = { to: at.dollars.find((d) => d.name === holds)!.id, amount, owner: address as Address, zcashAddress: noir.address };
    const quote = await askForReturn(DESK, asked, apart.fetch);
    const { recipient, destinationAsset } = quote.quoteRequest;
    if (recipient !== address || destinationAsset !== asked.to || quote.quote.amountOut !== String(amount) || !(await this.signed(quote))) throw new Error('That quote is not the one that was asked for.');
    const { depositAddress, depositMemo, amountInFormatted } = quote.quote;
    const txid = await noir.send(depositAddress, amountInFormatted, depositMemo);
    this.away.zec += Number(amountInFormatted);
    this.nextLook = 0;
    return { left: { txid, memo: depositMemo!, quote }, refund: noir.address };
  });

  /** Signs what a proof says, with the address people know or with the wallet it is about. */
  prove = plainly(async (claim: Claim, by: 'known' | 'wallet') => {
    const message = textOf(claim);
    if (by === 'known') return this.allowed(() => this.wallet.signMessage({ message }));
    const account = claim.wallet;
    // It can be in the same wallet app as the known address, or in Noir.
    const apps = [this.provider, getNoirWallet()?.ethereum as EIP1193Provider | undefined].filter((p) => !!p);
    const holds = async (app: EIP1193Provider) => (await app.request({ method: 'eth_accounts' })).some((a) => isAddressEqual(a, account));
    for (const app of apps) if (await holds(app)) return createWalletClient({ account, transport: custom(app) }).signMessage({ message });
    await this.provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
    if (!(await holds(this.provider))) throw new Error(`${this.name} did not offer ${short(account)}. Tick that account in it, next to ${short(this.owner)}.`);
    return createWalletClient({ account, transport: custom(this.provider) }).signMessage({ message });
  });

  /** On the way back no contract stands in between, so the page checks the quote with the contract's own key. */
  private signed(quote: SignedQuote) {
    const { r, s } = forContract(quote, zeroAddress);
    return this.apart.readContract({ address: this.at.near, abi: signatureAbi, functionName: 'valid', args: [sha256(toBytes(signedText(quote))), r, s] });
  }

  private mine = (call: Call) => ({ ...call, account: this.owner, chain: bscTestnet });
  private try = (call: Call) => this.client.simulateContract(this.mine(call));

  /** A wallet can show this page an address and still not let it be used here. Then it is asked for once more. */
  private allowed = <T>(use: () => Promise<T>) =>
    use().catch(async (error) => {
      if (!hasCode(error, 4100)) throw error;
      await this.provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
      return use();
    });

  /** Tries the call first, so the wallet never shows one that would fail. Then waits until it is on chain. */
  private async write(call: Call) {
    await this.try(call);
    await this.onChain(await this.allowed(() => this.wallet.writeContract(this.mine(call))));
  }

  private onChain = async (hash: Hash) => {
    for (let i = 0; i < 40; i++) {
      const receipt = await this.client.getTransactionReceipt({ hash }).catch(() => null);
      if (receipt?.status === 'reverted') throw new Error('BNB testnet turned that down.');
      if (receipt) return;
      await pause(1000);
    }
    throw new Error('BNB testnet has not taken that yet. Look again in a minute.');
  };

  private async toTestnet(asking = () => {}) {
    const there = async () => (await this.wallet.getChainId()) === bscTestnet.id;
    if (await there()) return;
    asking();
    const go = () => this.wallet.switchChain(bscTestnet);
    await go().catch(async (error) => {
      unlessNo(error);
      // It does not know the network yet.
      await this.wallet.addChain({ chain: bscTestnet }).then(go).catch(unlessNo);
    });
    if (!(await there())) throw new Error(`${this.name} did not switch to BNB testnet. Add that network in its settings, or use another wallet.`);
  }

  /** The desk gives a new wallet a little test BNB, so nobody has to find a faucet first. */
  private async fuel() {
    const has = () => bnbOf(this.client, this.owner);
    const had = await has();
    if (had >= ENOUGH) return;
    try {
      await desk('/gas', { to: this.owner });
    } catch (error) {
      // The little there is may do. If not, the wallet says so.
      if (had) return;
      throw error;
    }
    for (let i = 0; i < 20 && (await has()) < ENOUGH; i++) await pause(700);
  }
}

/** Runs an action, and says in plain words what went wrong. */
function plainly<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  return (...args: A) =>
    action(...args).catch((error): never => {
      throw new Error(reason(error));
    });
}

const hasCode = (error: unknown, wanted: number) => {
  const code = (e: unknown) => (e as { code?: number }).code === wanted;
  return code(error) || (error instanceof BaseError && !!error.walk(code));
};
const saidNo = (error: unknown) => hasCode(error, 4001);
const unlessNo = (error: unknown) => {
  if (saidNo(error)) throw error;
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
