import { createServer, type IncomingMessage } from 'node:http';
import { getAddress, isAddress, parseEther, type Address, type PublicClient } from 'viem';
import { dollarAbi, posternAbi, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Keys } from './keys.ts';
import { answer, Refused } from './quotes.ts';
import type { Sender } from './send.ts';

interface Setup {
  client: PublicClient;
  sender: Sender;
  at: Deployment;
  keys: Keys;
  /** ZEC in dollars */
  zecPrice: () => Promise<number>;
}

const PAYMENT = parseEther('10');
/** Enough BNB for a few hundred transactions on testnet, and what the desk keeps for its own. */
const GAS = parseEther('0.001');
const RESERVE = parseEther('0.005');
const EVERY = 15_000;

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

/** The test desk plays the part NEAR's 1Click service has on the live network, at the same paths. */
export function desk({ client, sender, at, keys, zecPrice }: Setup) {
  const balance = (address: Address) => client.getBalance({ address });

  /** Test money is free, but each address has to wait a little before it gets more. */
  const waits = () => {
    const last = new Map<Address, number>();
    return ({ to }: Record<string, unknown>) => {
      if (typeof to !== 'string' || !isAddress(to)) throw new Refused('to has to be a BNB Chain address');
      const address = getAddress(to);
      if (Date.now() - (last.get(address) ?? 0) < EVERY) throw new Refused('one at a time, every 15 seconds');
      last.set(address, Date.now());
      return address;
    };
  };
  const [forGas, forPay] = [waits(), waits()];

  const routes: Record<string, (body: Record<string, unknown>, query: URLSearchParams) => Promise<unknown>> = {
    'POST /v0/quote': async (body) => answer(body, at.dollars.map((d) => d.id), await zecPrice(), keys),

    'GET /v0/status': async (_, query) => {
      const depositAddress = query.get('depositAddress') ?? '';
      if (!isAddress(depositAddress)) throw new Refused('depositAddress has to be a BNB Chain address');
      const used = await client.readContract({ address: at.postern, abi: posternAbi, functionName: 'used', args: [depositAddress] });
      return { depositAddress, status: used ? 'PROCESSING' : 'PENDING_DEPOSIT' };
    },

    /** A little BNB for gas, so nobody has to find a faucet first. */
    'POST /gas': async (body) => {
      const to = forGas(body);
      if ((await balance(to)) >= GAS / 2n) return {};
      if ((await balance(sender.address)) < RESERVE) throw new Refused('the desk is out of test BNB. A faucet has more.');
      return { hash: await sender.pay(to, GAS) };
    },

    /** Someone paying the address you share, so there is something to see. */
    'POST /pay': async (body) => {
      const to = forPay(body);
      return { hash: await sender.write({ address: at.dollars[0].address, abi: dollarAbi, functionName: 'transfer', args: [to, PAYMENT] }) };
    },
  };

  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://desk');
    const reply = (status: number, body?: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    if (request.method === 'OPTIONS') return reply(204);
    const route = routes[`${request.method} ${url.pathname}`];
    if (!route) return reply(404, { message: 'there is nothing here' });
    try {
      reply(200, await route(request.method === 'POST' ? await read(request) : {}, url.searchParams));
    } catch (error) {
      if (error instanceof Refused) return reply(400, { message: error.message });
      console.error(error);
      reply(500, { message: 'the desk could not do that' });
    }
  });
}
