import { createServer, type IncomingMessage } from 'node:http';
import { formatEther, getAddress, isAddress, parseEther, type Address, type PublicClient } from 'viem';
import { ZEC } from '../../app/src/lib/near.ts';
import { dollarAbi, ENOUGH, posternAbi, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Keys } from './keys.ts';
import type { partner } from './partner.ts';
import { zecPrice } from './price.ts';
import { answer, mustHave, readMemo, Refused } from './quotes.ts';
import type { Sender } from './send.ts';
import { GAS, RESERVE, type Settler } from './settle.ts';
import type { site } from './site.ts';

interface Setup {
  client: PublicClient;
  sender: Sender;
  keys: Keys;
  /** what /desk says, for whoever runs it */
  page: () => Promise<string>;
  /** the site, if it is built */
  files?: ReturnType<typeof site>;
  /** ZEC in dollars */
  price?: () => Promise<number>;
  /** the way to NEAR's confidential quotes, if there is a key */
  near?: ReturnType<typeof partner>;
}

/** What the desk can only do once its contracts are there. */
interface Ready {
  at: Deployment;
  settler: Settler;
  /** where the desk takes ZEC, once its wallet is ready */
  zcashAddress: () => string;
}

type Routes = Record<string, (body: Record<string, unknown>, query: URLSearchParams) => Promise<unknown>>;

export const PAYMENT = parseEther('15');
/** Test money is free, but the ZEC it turns into is scarce. */
const PAYMENTS = 3;
const EVERY = 15_000;
const DAY = 864e5;

async function read(request: IncomingMessage) {
  let text = '';
  for await (const part of request) {
    text += part;
    if (text.length > 10_000) throw new Refused('that is too long');
  }
  try {
    return Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    throw new Refused('that is not JSON');
  }
}

/** Each address has to wait a little before it gets more, and gets only so much a day. */
function visitors(most = Infinity) {
  const came = new Map<Address, number[]>();
  return ({ to }: Record<string, unknown>) => {
    if (typeof to !== 'string' || !isAddress(to)) throw new Refused('to has to be a BNB Chain address');
    const address = getAddress(to);
    const times = (came.get(address) ?? []).filter((at) => Date.now() - at < DAY);
    if (Date.now() - (times.at(-1) ?? 0) < EVERY) throw new Refused('One at a time, every 15 seconds.');
    if (times.length >= most) throw new Refused(`That was test payment ${most} of ${most} for today. Test ZEC is scarce.`);
    came.set(address, [...times, Date.now()]);
    return address;
  };
}

const progress = (status: 'PENDING_DEPOSIT' | 'PROCESSING' | 'SUCCESS', hash?: string) => ({
  status,
  updatedAt: new Date().toISOString(),
  swapDetails: { destinationChainTxHashes: hash ? [{ hash }] : [] },
});

/**
 * The test desk plays the part NEAR's 1Click service has on the live network, at the same paths. It
 * serves the site too, so one program at one address is all there is to run.
 */
export function desk({ client, sender, keys, page, files, price = zecPrice, near }: Setup) {
  let routes: Routes = {};
  let facts = async () => 'export default null';
  let asked = 0;

  const start = ({ at, settler, zcashAddress }: Ready) => {
    const [forGas, forPay] = [visitors(), visitors(PAYMENTS)];
    const balance = (address: Address) => client.getBalance({ address });
    // The same for everyone, so the site can load it like its other files.
    facts = async () => `export default ${JSON.stringify({ ...at, zec: await price() })}`;
    routes = {
      /** Where the contracts are, for a site that was not told. */
      'GET /network': async () => at,

      'GET /v0/tokens': async () => [
        ...at.dollars.map((d) => ({ assetId: d.id, decimals: 18, blockchain: 'bsc', symbol: d.name, price: 1, contractAddress: d.address })),
        { assetId: ZEC, decimals: 8, blockchain: 'zec', symbol: 'ZEC', price: await price() },
      ],

      'POST /v0/quote': async (body) => answer(body, { dollars: at.dollars, zecPrice: await price(), free: settler.free, zcashAddress: zcashAddress(), keys }),

      'GET /v0/status': async (_, query) => {
        const [address, memo] = [query.get('depositAddress') ?? '', query.get('depositMemo')];
        if (memo) {
          if (!readMemo(memo, keys)) throw new Refused('that memo is not from this desk');
          const payout = await settler.payout(memo);
          return progress(payout ? 'SUCCESS' : 'PENDING_DEPOSIT', payout?.hash);
        }
        if (!isAddress(address)) throw new Refused('depositAddress is missing');
        const deposit = getAddress(address);
        const paid = settler.out.get(deposit);
        const used = paid || (await client.readContract({ address: at.postern, abi: posternAbi, functionName: 'used', args: [deposit] }));
        return progress(paid?.mined ? 'SUCCESS' : used ? 'PROCESSING' : 'PENDING_DEPOSIT', paid?.txid);
      },

      /** A little BNB for gas, so nobody has to find a faucet first. */
      'POST /gas': async (body) => {
        const to = forGas(body);
        if ((await balance(to)) >= ENOUGH) return {};
        if ((await balance(sender.address)) < RESERVE) throw new Refused('The desk is out of test BNB. ghostchain.io has a faucet.');
        return { hash: await sender.pay(to, GAS) };
      },

      /** Someone paying the address you share, so there is something to see. */
      'POST /pay': async (body) => {
        mustHave(Number(formatEther(PAYMENT)), { zecPrice: await price(), free: settler.free });
        const to = forPay(body);
        return { hash: await sender.write({ address: at.dollars[0].address, abi: dollarAbi, functionName: 'transfer', args: [to, PAYMENT] }) };
      },

      /** A confidential quote from NEAR itself, for the contract to check. */
      ...(near && { 'POST /near/v0/quote': (body: Record<string, unknown>) => near.quote(body) }),
    };
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://desk');
    const reply = (status: number, body?: unknown, type = typeof body === 'string' ? 'text/plain' : 'application/json') => {
      response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' });
      response.end(body === undefined || typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (request.method === 'OPTIONS') return reply(204);
    const reads = request.method === 'GET' || request.method === 'HEAD';
    if (reads && url.pathname === '/desk') return reply(200, await page());
    if (reads && url.pathname === '/network.js') return reply(200, await facts(), 'text/javascript');
    if (reads && files?.(url.pathname, request.headers['accept-encoding'] ?? '', response)) return;
    const what = `${request.method} ${url.pathname}`;
    const route = routes[what];
    if (!route) return Object.keys(routes).length ? reply(404, { message: 'There is nothing here.' }) : reply(503, { message: 'The desk is still starting. Try again in a minute.' });
    // Robots that look for something else are no visitors, and the desk itself asks for quotes too.
    if (what !== 'POST /v0/quote') asked = Date.now();
    try {
      reply(200, await route(request.method === 'POST' ? await read(request) : {}, url.searchParams));
    } catch (error) {
      if (error instanceof Refused) return reply(400, { message: error.message });
      console.error(error);
      reply(500, { message: 'The desk could not do that.' });
    }
  });
  /** Whether someone was here in the last three minutes. */
  const busy = () => Date.now() - asked < 3 * 60_000;
  return { server, start, busy };
}
