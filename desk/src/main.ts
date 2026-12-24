import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { createWalletClient, fallback, formatEther, http, isAddress, parseEther } from 'viem';
import network from '../../app/src/network.json' with { type: 'json' };
import { bscTestnet, connect, deployment, dollarAbi } from '../../app/src/lib/testnet.ts';
import { desk } from './desk.ts';
import { keysFrom } from './keys.ts';
import { Mover } from './mover.ts';
import { LARGEST } from './quotes.ts';
import { sender as from } from './send.ts';

const env = new URL('../.env', import.meta.url);
if (existsSync(env)) process.loadEnvFile(env);
const { PORT = '8787', RPC } = process.env;
let secret = process.env.DESK_SECRET;

if (process.argv[2] === 'keys') {
  if (!secret) {
    secret = `0x${randomBytes(32).toString('hex')}`;
    writeFileSync(env, `DESK_SECRET=${secret}\n`, { flag: 'a', mode: 0o600 });
    console.log('Made desk/.env with a new secret. Git leaves it out. Show it to nobody.\n');
  }
  const { quotesPublic, bnb } = keysFrom(secret);
  console.log(`The key it signs quotes with   ${quotesPublic}`);
  console.log(`Its address on BNB testnet     ${bnb.address}`);
  process.exit();
}

const { testNetwork } = network;
if (!isAddress(testNetwork)) throw new Error('app/src/network.json has no address yet. Deploy TestNetwork first, as the README says.');

const say = (line: string) => console.log(`${new Date().toISOString().slice(0, 19)} ${line}`);
const keys = keysFrom(secret);
const urls = RPC ? [RPC] : bscTestnet.rpcUrls.default.http;
const client = connect(urls);
const sender = from(client, createWalletClient({ account: keys.bnb, chain: bscTestnet, transport: fallback(urls.map((url) => http(url))) }));
const at = await deployment(client, testNetwork);

const gas = await client.getBalance({ address: sender.address });
if (gas < parseEther('0.001')) throw new Error(`${sender.address} has ${formatEther(gas)} test BNB. Send it 0.01 or more.`);

/** ZEC as NEAR prices it, asked for at most once a minute. */
let price = 700;
let asked = 0;
async function zecPrice() {
  if (Date.now() - asked > 60_000) {
    asked = Date.now();
    const tokens = await fetch('https://1click.chaindefuser.com/v0/tokens', { signal: AbortSignal.timeout(5_000) })
      .then((r) => r.json() as Promise<{ assetId: string; price: number }[]>)
      .catch(() => []);
    price = tokens.find((t) => t.assetId === 'nep141:zec.omft.near')?.price ?? price;
  }
  return price;
}

// Test dollars to pay visitors with. Anyone can make them.
const [{ address: usdt }] = at.dollars;
if ((await client.readContract({ address: usdt, abi: dollarAbi, functionName: 'balanceOf', args: [sender.address] })) < parseEther('10000')) {
  await sender.write({ address: usdt, abi: dollarAbi, functionName: 'mint', args: [sender.address, parseEther('100000')] });
}

desk({ client, sender, at, keys, zecPrice }).listen(Number(PORT), () => say(`the desk is open on port ${PORT}`));

const mover = new Mover({ client, sender, at, quotes: `http://localhost:${PORT}`, largest: LARGEST, say });
for (;;) {
  await mover.round().catch((error) => say(`could not read BNB testnet: ${error instanceof Error ? error.message.split('\n')[0] : error}`));
  await new Promise((done) => setTimeout(done, 4_000));
}
