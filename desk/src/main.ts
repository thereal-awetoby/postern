import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWalletClient, fallback, formatEther, http } from 'viem';
import written from '../../app/src/network.json' with { type: 'json' };
import { OTHER_NODES, TEST_NODES } from '../../app/src/lib/hosts.ts';
import { bscTestnet, connect, type Deployment } from '../../app/src/lib/testnet.ts';
import { DEPLOYING, deployContracts, findContracts, stock } from './contract.ts';
import { desk } from './desk.ts';
import { Events } from './events.ts';
import { keysFrom } from './keys.ts';
import { Mover } from './mover.ts';
import { LARGEST } from './quotes.ts';
import { sender as from } from './send.ts';
import { RESERVE, Settler } from './settle.ts';
import { Zcash } from './zcash.ts';

const BNB_FAUCET = 'https://faucet.quicknode.com/bnb/testnet';
const ZEC_FAUCET = 'https://faucet.testnet.valargroup.dev';
const MINUTE = 60_000;

const env = new URL('../.env', import.meta.url);
if (existsSync(env)) process.loadEnvFile(env);
if (!process.env.DESK_SECRET) {
  process.env.DESK_SECRET = randomBytes(32).toString('hex');
  writeFileSync(env, `DESK_SECRET=${process.env.DESK_SECRET}\n`, { flag: 'a', mode: 0o600 });
  console.log('Made a secret for the desk in desk/.env. Git leaves it out. Show it to nobody.');
}
const { DESK_SECRET, PORT = '8787', RPC, ZCASH_TOOL = 'zcash-devtool', ZCASH_DIR = fileURLToPath(new URL('../.zcash', import.meta.url)), ZCASH_SERVER = 'zecrocks', RENDER_EXTERNAL_URL } = process.env;

/** The last things the desk did. They are on its front page too. */
const said: string[] = [];
let latest = '';
const say = (line: string) => {
  if (line === latest) return;
  latest = line;
  said.push(`${new Date().toISOString().slice(0, 19)} ${line}`);
  if (said.length > 25) said.shift();
  console.log(said.at(-1));
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Tries until it works, and says why it did not. */
async function insist<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      say(`${what}: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
      await pause(10_000);
    }
  }
}

const keys = keysFrom(DESK_SECRET);
const urls = RPC ? [RPC] : [...TEST_NODES, ...OTHER_NODES];
const client = connect(urls);
const wallet = createWalletClient({ account: keys.bnb, chain: bscTestnet, transport: fallback(urls.map((url) => http(url))) });
const sender = from(client, wallet);
// The desk's Zcash wallet was first paid after block 4,778,000 on testnet.
const zcash = new Zcash({ tool: ZCASH_TOOL, dir: ZCASH_DIR, words: keys.zcash, birthday: 4_778_000, server: ZCASH_SERVER });

const holds = async () => formatEther(await client.getBalance({ address: sender.address }));
let contracts = 'not there yet';
let zec = 'still reading the chain';

/** For whoever runs the desk. */
const page = async () => `Postern test desk

Contracts on BNB testnet, as app/src/network.json takes them
  ${contracts}

Its address on BNB testnet, and the test BNB there
  ${sender.address}
  ${await holds().catch(() => 'BNB testnet does not answer')}

Its address on Zcash testnet, and the test ZEC there
  ${zcash.address || '-'}
  ${zec}

Lately
${said.map((line) => `  ${line}`).join('\n')}
`;

const { server, start, busy } = desk({ client, sender, keys, page });
server.listen(Number(PORT), () => say(`the desk is on port ${PORT}`));

const zcashReady = insist('Zcash testnet', () => zcash.start()).then(() => say(`it takes ZEC at ${zcash.address}`));

const at = await insist('BNB testnet', async () => {
  const found = await findContracts(client, keys, (written.contracts as Deployment | null)?.network ?? '');
  if (found) return found;
  const needs = DEPLOYING * 2n * (await client.getGasPrice()) + RESERVE;
  if ((await client.getBalance({ address: sender.address })) < needs) {
    contracts = `not there yet. The desk needs ${Math.ceil(Number(formatEther(needs)) * 100) / 100} test BNB first, from ${BNB_FAUCET}`;
    throw new Error('waiting for test BNB');
  }
  say('putting the contracts on BNB testnet');
  await deployContracts(client, wallet, keys);
  throw new Error('waiting for the contracts to show up');
});
contracts = JSON.stringify(at, null, 2).replaceAll('\n', '\n  ');
say(`the contracts are at ${at.network}`);
await insist('BNB testnet', () => stock(client, sender, at));

const events = new Events(client, at);
const settler = new Settler({ client, sender, at, events, keys, zcash, say });
const mover = new Mover({ client, sender, at, events, quotes: `http://localhost:${PORT}`, largest: LARGEST, say });
start({ at, settler, zcashAddress: () => zcash.address });

/** Again and again: often while someone is here, and now and then when nobody is. */
async function keepOn(what: string, often: number, seldom: number, round: () => Promise<void>) {
  for (;;) {
    await insist(what, round);
    for (const until = Date.now() + seldom; Date.now() < until; ) {
      await pause(often);
      if (busy()) break;
    }
  }
}

void keepOn('BNB testnet', 4_000, MINUTE / 2, async () => {
  await events.read();
  await mover.round();
});
void zcashReady.then(() =>
  keepOn('Zcash testnet', 20_000, 2 * MINUTE, async () => {
    await settler.round();
    const spendable = await zcash.spendable();
    zec = spendable ? String(spendable / 1e8) : `nothing yet. ${ZEC_FAUCET} has some`;
  }),
);

// Render puts a free server to sleep after 15 minutes without a visitor. Doors have to work while nobody looks.
if (RENDER_EXTERNAL_URL) setInterval(() => void fetch(RENDER_EXTERNAL_URL).catch(() => {}), 10 * MINUTE);
