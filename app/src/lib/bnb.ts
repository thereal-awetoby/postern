import { createClient, defineChain, formatUnits, parseAbi, type Address } from 'viem';
import { getBalance, getTransactionCount, readContract } from 'viem/actions';
import ada from '../coins/ada.webp';
import btcb from '../coins/btcb.webp';
import cake from '../coins/cake.webp';
import doge from '../coins/doge.webp';
import eth from '../coins/eth.webp';
import fdusd from '../coins/fdusd.webp';
import link from '../coins/link.webp';
import sol from '../coins/sol.webp';
import usd1 from '../coins/usd1.webp';
import wbnb from '../coins/wbnb.webp';
import xrp from '../coins/xrp.webp';
import bnb from '../tokens/bnb.svg';
import usdc from '../tokens/usdc.svg';
import usdt from '../tokens/usdt.svg';
import { LIVE_NODES } from './hosts.ts';
import { known } from './roads';
import { through } from './testnet.ts';

const bsc = defineChain({
  id: 56,
  name: 'BNB Smart Chain',
  nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  rpcUrls: { default: { http: LIVE_NODES } },
  contracts: { multicall3: { address: '0xca11bde05977b3631167028862be2a173976ca11' } },
});

const client = createClient({
  chain: bsc,
  batch: { multicall: true },
  transport: through(LIVE_NODES, known.fetch),
});

const abi = parseAbi(['function balanceOf(address) view returns (uint256)', 'function latestAnswer() view returns (int256)']);

interface Coin {
  name: string;
  logo: string;
  /** its contract, which BNB itself does not have */
  at?: Address;
  /** Chainlink's price for it, with 8 decimals. A dollar needs none. */
  price?: Address;
  decimals?: number;
}
const BNB_PRICE = '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE';

/** What most people hold on BNB Chain. */
const coins: Coin[] = [
  { name: 'BNB', logo: bnb, price: BNB_PRICE },
  { name: 'WBNB', logo: wbnb, at: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', price: BNB_PRICE },
  { name: 'USDT', logo: usdt, at: '0x55d398326f99059fF775485246999027B3197955' },
  { name: 'USDC', logo: usdc, at: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d' },
  { name: 'USD1', logo: usd1, at: '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d' },
  { name: 'FDUSD', logo: fdusd, at: '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409' },
  { name: 'BTCB', logo: btcb, at: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', price: '0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf' },
  { name: 'ETH', logo: eth, at: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', price: '0x9ef1B8c0E4F7dc8bF5719Ea496883DC6401d5b2e' },
  { name: 'SOL', logo: sol, at: '0x570A5D26f7765Ecb712C0924E4De545B89fD43dF', price: '0x0E8a53DD9c13589df6382F13dA6B3Ec8F919B323' },
  { name: 'XRP', logo: xrp, at: '0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE', price: '0x93A67D414896A280bF8FFB3b389fE3686E014fda' },
  { name: 'ADA', logo: ada, at: '0x3EE2200Efb3400fAbB9AacF31297cBdD1d435D47', price: '0xa767f745331D267c7751297D982b050c93985627' },
  { name: 'DOGE', logo: doge, at: '0xbA2aE424d960c26247Dd6c32edC70B295c744C43', price: '0x3AB0A0d137D4F946fBB19eecc6e92E64660231C8', decimals: 8 },
  { name: 'CAKE', logo: cake, at: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', price: '0xB6064eD41d4f67e353768aA239cA86f4F73665a1' },
  { name: 'LINK', logo: link, at: '0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD', price: '0xca236E327F629f9Fc2c30A4E95775EbF0B89fac8' },
];

export interface Exposed {
  address: Address;
  /** what is worth a cent or more, the most valuable first */
  holds: { name: string; logo: string; amount: number; usd: number }[];
  total: number;
  /** transactions the address has sent */
  sent: number;
}

/** What anyone can read about an address on BNB Chain, right now. */
export async function lookUp(address: Address): Promise<Exposed> {
  const read = async ({ name, logo, at, price, decimals = 18 }: Coin) => {
    const [units, answer] = await Promise.all([
      at ? readContract(client, { address: at, abi, functionName: 'balanceOf', args: [address] }) : getBalance(client, { address }),
      price ? readContract(client, { address: price, abi, functionName: 'latestAnswer' }) : 10n ** 8n,
    ]);
    const amount = Number(formatUnits(units, decimals));
    return { name, logo, amount, usd: amount * Number(formatUnits(answer, 8)) };
  };
  const [sent, ...all] = await Promise.all([getTransactionCount(client, { address }), ...coins.map(read)]);
  const holds = all.filter((h) => h.usd >= 0.01).sort((a, b) => b.usd - a.usd);
  return { address, holds, total: holds.reduce((sum, h) => sum + h.usd, 0), sent };
}
