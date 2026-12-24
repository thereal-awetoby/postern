import { createPublicClient, defineChain, fallback, getContract, http, isAddressEqual, parseAbi, parseEventLogs, type Address, type PublicClient } from 'viem';

export const bscTestnet = defineChain({
  id: 97,
  name: 'BNB Smart Chain Testnet',
  nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 },
  rpcUrls: { default: { http: ['https://bsc-testnet-rpc.publicnode.com', 'https://bsc-testnet.drpc.org'] } },
  blockExplorers: { default: { name: 'BscScan', url: 'https://testnet.bscscan.com' } },
  contracts: { multicall3: { address: '0xca11bde05977b3631167028862be2a173976ca11' } },
});

/** Nodes of someone else. Only these are asked about the owner's other wallets, so no node sees both. */
export const OTHER_NODES = ['https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://data-seed-prebsc-2-s1.bnbchain.org:8545'];

export const connect = (urls: readonly string[] = bscTestnet.rpcUrls.default.http) =>
  createPublicClient({ chain: bscTestnet, batch: { multicall: { batchSize: 16_384 } }, transport: fallback(urls.map((url) => http(url))) }) as PublicClient;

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

export interface Deployment {
  /** the one that deployed the others */
  network: Address;
  /** takes quotes from our test desk */
  postern: Address;
  /** has the settings of BNB Chain, for checking quotes from NEAR's live service */
  live: Address;
  dollars: { name: 'USDT' | 'USDC'; address: Address; id: string }[];
  since: bigint;
}

/** Everything about the test network hangs off one contract. */
export async function deployment(client: PublicClient, address: Address): Promise<Deployment> {
  const { read } = getContract({ client, address, abi: networkAbi });
  const [postern, live, usdt, usdc, since] = await Promise.all([read.postern(), read.live(), read.usdt(), read.usdc(), read.since()]);
  return {
    network: address,
    postern,
    live,
    dollars: [
      { name: 'USDT', address: usdt, id: 'testnet:usdt' },
      { name: 'USDC', address: usdc, id: 'testnet:usdc' },
    ],
    since,
  };
}

/** What the owner of an address has set, and how much of today's limit is used. */
export async function rulesOf(client: PublicClient, postern: Address, owner: Address) {
  const [destination, keeper, maxCostBps, day, last, dailyCap, pulled] = await client.readContract({ address: postern, abi: posternAbi, functionName: 'rules', args: [owner] });
  const today = Math.floor(Date.now() / 864e5);
  return { open: BigInt(destination) !== 0n, destination, keeper, maxCostBps, dailyCap, used: day === today ? pulled : 0n, last: BigInt(last) };
}

/**
 * An owner's events, newest first. Each one names the block of the one before it, so this asks for
 * single blocks and never has to search.
 */
export async function* historyOf(client: PublicClient, postern: Address, owner: Address, last: bigint) {
  for (let block = last; block > 0n; ) {
    const logs = await client.getLogs({ address: postern, fromBlock: block, toBlock: block });
    const events = parseEventLogs({ abi: posternAbi, logs }).filter((e) => isAddressEqual(e.args.owner, owner));
    if (!events.length) throw new Error(`no events in block ${block}`);
    yield* events.toReversed();
    block = events[0].args.previous;
  }
}

/** Reads events a stretch of blocks at a time. A node that refuses a long stretch is asked for half. */
export async function eventsBetween<T>(from: bigint, to: bigint, read: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>) {
  const found: T[] = [];
  let stretch = 50_000n;
  for (let at = from; at <= to; ) {
    const end = at + stretch - 1n < to ? at + stretch - 1n : to;
    try {
      found.push(...(await read(at, end)));
      at = end + 1n;
    } catch (error) {
      if (stretch <= 500n) throw error;
      stretch /= 2n;
    }
  }
  return found;
}
