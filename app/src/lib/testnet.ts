import { createPublicClient, defineChain, fallback, getContract, http, isAddressEqual, parseAbi, parseEther, parseEventLogs, type Address, type PublicClient } from 'viem';
import { TEST_NODES } from './hosts.ts';

export const bscTestnet = defineChain({
  id: 97,
  name: 'BNB Smart Chain Testnet',
  nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 },
  rpcUrls: { default: { http: TEST_NODES } },
  blockExplorers: { default: { name: 'BscScan', url: 'https://testnet.bscscan.com' } },
  contracts: { multicall3: { address: '0xca11bde05977b3631167028862be2a173976ca11' } },
});

/**
 * Asks the nodes in this order. `fetchFn` is the way out for the requests, if it is not the usual one.
 * Through Nym every try takes a while, so a node that fails is not asked twice before the next one.
 */
export const through = (urls: string[], fetchFn?: typeof fetch) =>
  fallback(
    urls.map((url) => http(url, fetchFn && { fetchFn, timeout: 45_000, retryCount: 0 })),
    fetchFn && { retryCount: 1 },
  );

export const connect = (urls = TEST_NODES, fetchFn?: typeof fetch) =>
  createPublicClient({ chain: bscTestnet, batch: { multicall: { batchSize: 16_384 } }, transport: through(urls, fetchFn) }) as PublicClient;

export const posternAbi = parseAbi([
  'struct Quote { address owner; address token; address depositAddress; uint256 amountIn; uint256 minAmountIn; uint256 amountOut; uint256 minAmountOut; uint256 refundFee; uint256 withdrawFee; uint256 slippage; uint256 timeEstimate; uint256 waitMs; string swapType; string referral; string recipient; string amountInFormatted; string amountInUsd; string amountOutFormatted; string amountOutUsd; string deadline; string timeWhenInactive; string timestamp; bytes32 r; bytes32 s; }',
  'function open(string zcashAddress, address keeper, uint16 maxCostBps, uint128 dailyCap)',
  'function close()',
  'function move(Quote q) payable',
  'function quoteText(Quote q) view returns (bytes)',
  'function near() view returns (address)',
  'function assetId(address token) view returns (string)',
  'function used(address depositAddress) view returns (bool)',
  'function rules(address owner) view returns (bytes32 destination, address keeper, uint16 maxCostBps, uint32 day, uint48 last, uint128 dailyCap, uint128 pulled)',
  'event Opened(address indexed owner, string zcashAddress, address keeper, uint16 maxCostBps, uint128 dailyCap, uint256 previous)',
  'event Closed(address indexed owner, uint256 previous)',
  'event Moved(address indexed owner, address indexed token, uint256 amount, address depositAddress, uint256 previous)',
  'error Shut()',
  'error Flagged()',
  'error NotAllowed()',
  'error NotShielded()',
  'error UnknownToken()',
  'error WrongValue()',
  'error NotYourAddress()',
  'error NotSignedByNear()',
  'error AlreadyUsed()',
  'error Expired()',
  'error TooExpensive()',
  'error OverDailyCap()',
  'error BadText()',
  'error TransferFailed()',
]);

export const signatureAbi = parseAbi(['function valid(bytes32 hash, bytes32 r, bytes32 s) view returns (bool)', 'function KEY() view returns (bytes32)']);

export const dollarAbi = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
  'function transfer(address to, uint256 value) returns (bool)',
  'function mint(address to, uint256 value)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

export const networkAbi = parseAbi([
  'function postern() view returns (address)',
  'function live() view returns (address)',
  'function usdt() view returns (address)',
  'function usdc() view returns (address)',
  'function since() view returns (uint256)',
  'function paidIn(address payer, bytes32 what) view returns (uint256)',
  'function pay(address dollar, address to, uint256 value, bytes32 what)',
]);

/** Enough BNB to open a door on testnet, even with a wallet that pays ten times the usual price for gas. */
export const ENOUGH = parseEther('0.0003');

/** Where everything is. It never changes, so it can be written down. */
export interface Deployment {
  /** the one that deployed the others */
  network: Address;
  /** takes quotes from our test desk */
  postern: Address;
  /** checks the signatures under those quotes */
  near: Address;
  /** has the settings of BNB Chain, for checking quotes from NEAR's live service */
  live: Address;
  dollars: { name: 'USDT' | 'USDC'; address: Address; id: string }[];
  /** the block all of it was deployed in */
  since: number;
  /** a wallet of the desk's own that makes a whole trip every day, for anyone to look at */
  walker?: Address;
  /** what one ZEC cost when the page was loaded */
  zec?: number;
  /** the kind of confidential quote the desk can get from NEAR's live service, if it has a key for that */
  confidential?: string;
}

/** Everything about the test network hangs off one contract. */
export async function deployment(client: PublicClient, address: Address): Promise<Deployment> {
  const { read } = getContract({ client, address, abi: networkAbi });
  const [postern, live, usdt, usdc, since] = await Promise.all([read.postern(), read.live(), read.usdt(), read.usdc(), read.since()]);
  return {
    network: address,
    postern,
    near: await client.readContract({ address: postern, abi: posternAbi, functionName: 'near' }),
    live,
    dollars: [
      { name: 'USDT', address: usdt, id: 'testnet:usdt' },
      { name: 'USDC', address: usdc, id: 'testnet:usdc' },
    ],
    since: Number(since),
  };
}

const chainAbi = parseAbi(['function getBlockNumber() view returns (uint256)', 'function getEthBalance(address owner) view returns (uint256)']);
const chain = { address: bscTestnet.contracts.multicall3.address, abi: chainAbi } as const;
/** The latest block and an address's BNB, asked in a way that goes along with other questions in one request. */
export const blockNow = (client: PublicClient) => client.readContract({ ...chain, functionName: 'getBlockNumber' });
export const bnbOf = (client: PublicClient, owner: Address) => client.readContract({ ...chain, functionName: 'getEthBalance', args: [owner] });

/** What the owner of an address has set, and how much of today's limit is used. */
export async function rulesOf(client: PublicClient, postern: Address, owner: Address) {
  const [destination, keeper, maxCostBps, day, last, dailyCap, pulled] = await client.readContract({ address: postern, abi: posternAbi, functionName: 'rules', args: [owner] });
  const today = Math.floor(Date.now() / 864e5);
  return { open: BigInt(destination) !== 0n, destination, keeper, maxCostBps, dailyCap, used: day === today ? pulled : 0n, last: BigInt(last) };
}

/**
 * The events in one block. Many public nodes no longer search old blocks, but they all still have the
 * transactions, and each of those comes with its events.
 */
async function eventsIn(client: PublicClient, postern: Address, block: bigint) {
  const logs = await client.getLogs({ address: postern, fromBlock: block, toBlock: block }).catch(() => []);
  if (logs.length) return logs;
  const { transactions } = await client.getBlock({ blockNumber: block, includeTransactions: true });
  const calls = transactions.filter(({ to }) => to && isAddressEqual(to, postern));
  // Someone may have called it through another contract.
  const receipts = await Promise.all((calls.length ? calls : transactions).map(({ hash }) => client.getTransactionReceipt({ hash })));
  return receipts.flatMap(({ logs }) => logs).filter(({ address }) => isAddressEqual(address, postern));
}

/**
 * An owner's events, newest first, a block at a time. Each event names the block of the one before
 * it, so this never has to search. `before` is where the older ones go on, or 0.
 */
export async function* historyOf(client: PublicClient, postern: Address, owner: Address, last: bigint) {
  for (let block = last; block > 0n; ) {
    const events = parseEventLogs({ abi: posternAbi, logs: await eventsIn(client, postern, block) }).filter((e) => isAddressEqual(e.args.owner, owner));
    if (!events.length) throw new Error(`no events in block ${block}`);
    block = events[0].args.previous;
    yield { events: events.toReversed(), before: block };
  }
}

/** The most blocks a node answers for at once. */
export const STRETCH = 10_000n;

/** Reads events in stretches, a few at a time. A node that refuses a stretch is asked for its halves. */
export async function eventsBetween<T>(from: bigint, to: bigint, read: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>) {
  const part = async (a: bigint, b: bigint): Promise<T[]> => {
    try {
      return await read(a, b);
    } catch (error) {
      if (b - a < STRETCH / 5n) throw error;
      const half = (a + b) / 2n;
      return [...(await part(a, half)), ...(await part(half + 1n, b))];
    }
  };
  const found: T[] = [];
  for (let at = from; at <= to; ) {
    const some: Promise<T[]>[] = [];
    for (; at <= to && some.length < 4; at += STRETCH) some.push(part(at, at + STRETCH - 1n < to ? at + STRETCH - 1n : to));
    found.push(...(await Promise.all(some)).flat());
  }
  return found;
}
