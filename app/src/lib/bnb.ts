import { createClient, defineChain, fallback, formatUnits, http, parseAbi, type Address } from 'viem';
import { getBalance, getTransactionCount, readContract } from 'viem/actions';

const rpc = ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org', 'https://bsc.drpc.org'];
const bsc = defineChain({
  id: 56,
  name: 'BNB Smart Chain',
  nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  rpcUrls: { default: { http: rpc } },
  contracts: { multicall3: { address: '0xca11bde05977b3631167028862be2a173976ca11' } },
});

const client = createClient({
  chain: bsc,
  batch: { multicall: true },
  transport: fallback(rpc.map((url) => http(url))),
});

const abi = parseAbi(['function balanceOf(address) view returns (uint256)', 'function latestAnswer() view returns (int256)']);
const USDT = '0x55d398326f99059fF775485246999027B3197955';
const USDC = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
const BNB_PRICE = '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE'; // Chainlink, 8 decimals

export interface Exposed {
  address: Address;
  holds: { token: 'USDT' | 'USDC' | 'BNB'; amount: number; usd: number }[];
  total: number;
  /** transactions the address has sent */
  sent: number;
}

/** What anyone can read about an address on BNB Chain, right now. */
export async function lookUp(address: Address): Promise<Exposed> {
  const read = (token: Address) => readContract(client, { address: token, abi, functionName: 'balanceOf', args: [address] });
  const [bnb, usdt, usdc, price, sent] = await Promise.all([
    getBalance(client, { address }),
    read(USDT),
    read(USDC),
    readContract(client, { address: BNB_PRICE, abi, functionName: 'latestAnswer' }),
    getTransactionCount(client, { address }),
  ]);
  const amount = (n: bigint) => Number(formatUnits(n, 18));
  const holds: Exposed['holds'] = [
    { token: 'USDT', amount: amount(usdt), usd: amount(usdt) },
    { token: 'USDC', amount: amount(usdc), usd: amount(usdc) },
    { token: 'BNB', amount: amount(bnb), usd: amount(bnb) * Number(formatUnits(price, 8)) },
  ];
  return { address, holds, total: holds.reduce((sum, h) => sum + h.usd, 0), sent };
}
