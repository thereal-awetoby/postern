import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWalletClient, fallback, formatEther, http } from 'viem';
import { OTHER_NODES, TEST_NODES } from '../../app/src/lib/hosts.ts';
import { bscTestnet, connect } from '../../app/src/lib/testnet.ts';
import { DEPLOYING, deployContracts, findContracts, stock } from './contract.ts';
import { desk, PAYMENT } from './desk.ts';
import { Events } from './events.ts';
import { keysFrom } from './keys.ts';
import { Mover } from './mover.ts';
import { partner } from './partner.ts';
import { zecPrice } from './price.ts';
import { FEE, intoZatoshis, LARGEST } from './quotes.ts';
import { sender as from } from './send.ts';
import { RESERVE, Settler } from './settle.ts';
import { site } from './site.ts';
import { publish } from './source.ts';
import { zcashTool } from './tool.ts';
import { Walker } from './walker.ts';
import { why } from './why.ts';
import { Zcash } from './zcash.ts';

const BNB_FAUCET = 'https://ghostchain.io/faucet/bnb-testnet';
const ZEC_FAUCET = 'https://faucet.testnet.valargroup.dev';
const NEAR_KEYS = 'https://partners.near-intents.org';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** What a visitor costs in test BNB: gas for two wallets, and the desk's own transactions. */
const VISIT = 0.0007;

const folder = fileURLToPath(new URL('..', import.meta.url));
const env = `${folder}.env`;
if (existsSync(env)) process.loadEnvFile(env);
if (!process.env.DESK_SECRET) {
  process.env.DESK_SECRET = randomBytes(32).toString('hex');
  writeFileSync(env, `DESK_SECRET=${process.env.DESK_SECRET}\n`, { flag: 'a', mode: 0o600 });
  console.log('Made a secret for the desk in desk/.env. Git leaves it out. Keep a copy, and show it to nobody.');
}
const { DESK_SECRET, NEAR_KEY, PORT = '8787', RPC, ZCASH_TOOL, ZCASH_DIR = `${folder}.zcash`, ZCASH_SERVER = 'zecrocks' } = process.env;

const now = () => new Date().toISOString().slice(0, 19);

/** The last things the desk did. They are on its page too. */
const said: { at: string; line: string; again: number; last?: string }[] = [];
const say = (line: string) => {
  const before = said.at(-1);
  if (before?.line === line) return void Object.assign(before, { again: before.again + 1, last: now() });
  said.push({ at: now(), line, again: 0 });
  if (said.length > 25) said.shift();
  console.log(now(), line);
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Tries until it works, and says why it did not. */
async function insist<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      say(`${what}: ${why(error)}`);
      await pause(10_000);
    }
  }
}

const keys = keysFrom(DESK_SECRET);
const urls = RPC ? [RPC] : [...TEST_NODES, ...OTHER_NODES];
const client = connect(urls);
const transport = fallback(urls.map((url) => http(url)));
const wallet = createWalletClient({ account: keys.bnb, chain: bscTestnet, transport });
const sender = from(client, wallet);
// The desk's Zcash wallet was first paid after block 4,778,000 on testnet.
const zcash = new Zcash({ dir: ZCASH_DIR, words: keys.zcash, birthday: 4_778_000, server: ZCASH_SERVER });

/** What is left of a test coin, how long it lasts, and where there is more when it runs low. */
function left(has: number, kept: number, each: number, what: string, faucet: string) {
  const more = Math.max(0, Math.floor((has - kept) / each));
  return `${has}, enough for about ${more} ${what}${more < 10 ? `. ${faucet} has more` : ''}`;
}
const holds = async () => left(Number(formatEther(await client.getBalance({ address: sender.address }))), Number(formatEther(RESERVE)), VISIT, 'visitors', BNB_FAUCET);
let contracts = 'not there yet';
let zec = 'still reading the chain';
let confidential = NEAR_KEY ? 'there is a key, and NEAR is being asked' : `not without a key from ${NEAR_KEYS}. NEAR_KEY in desk/.env is for that`;
/** How far the desk has read each chain, and when. */
const upTo = { bnb: '-', zcash: '-' };

/** For whoever runs the desk. */
const page = async () => `Postern test desk

Contracts on BNB testnet
  ${contracts}

Its address on BNB testnet, and the test BNB there
  ${sender.address}
  ${await holds().catch(() => 'BNB testnet does not answer')}

Its address on Zcash testnet, and the test ZEC there
  ${zcash.address || '-'}
  ${zec}

Confidential quotes from NEAR's live service
  ${confidential}

It has read
  BNB testnet up to ${upTo.bnb}
  Zcash testnet up to ${upTo.zcash}
  It is ${now()} here

Lately
${said.map(({ at, line, again, last }) => `  ${at} ${line}${again ? ` (${again} more times, the last at ${last})` : ''}`).join('\n')}
`;

const built = fileURLToPath(new URL('../../app/dist', import.meta.url));
const files = existsSync(built) ? site(built) : undefined;
const near = NEAR_KEY ? partner(NEAR_KEY) : undefined;
const { server, start, busy } = desk({ client, sender, keys, page, files, near });
server.listen(Number(PORT), () => say(`${files ? 'the site and the desk are' : 'the desk is'} on port ${PORT}`));

const zcashReady = insist('Zcash testnet', async () => zcash.start(ZCASH_TOOL ?? (await zcashTool(folder)))).then(() => say(`it takes ZEC at ${zcash.address}`));

const at = await insist('BNB testnet', async () => {
  const found = await findContracts(client, keys);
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
at.walker = keys.walker.address;
void (async () => {
  while (near && !at.confidential) {
    try {
      at.confidential = await near.best();
      confidential = `yes, ${at.confidential} ones`;
    } catch (error) {
      // A key that does not work now will not work a second later.
      confidential = `not right now. ${why(error)}`;
      await pause(10 * MINUTE);
    }
  }
})();
contracts = JSON.stringify(at, null, 2).replaceAll('\n', '\n  ');
say(`the contracts are at ${at.network}`);
await insist('BNB testnet', () => stock(client, sender, at));
// A private chain is nobody else's business.
if (!RPC)
  void publish(at).then(
    (given) => given && say(`gave Sourcify the source of ${given} contracts`),
    (error: Error) => say(`the source of the contracts: ${error.message}`),
  );

// The first node is the only one that answers for thousands of blocks at once. A private chain starts
// all over again now and then, so nothing about it is kept.
const events = new Events(client, at, RPC ? {} : { far: connect([urls[0]]), file: `${ZCASH_DIR}.events.json`, say });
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
  upTo.bnb = `block ${events.next - 1n} at ${now()}`;
  await mover.round();
});
void zcashReady.then(() =>
  keepOn('Zcash testnet', 20_000, 2 * MINUTE, async () => {
    await settler.round();
    const each = intoZatoshis(Number(formatEther(PAYMENT)), await zecPrice());
    zec = left(Math.max(0, settler.free ?? 0) / 1e8, FEE / 1e8, each / 1e8, 'test payments', ZEC_FAUCET);
    upTo.zcash = `block ${zcash.height()} at ${now()}`;
  }),
);

// Once a day the desk goes the whole way itself, so there is always a trip that anyone can check. It
// does so while nobody is here, because a small server is slow with two payments at a time.
const walker = new Walker({ client, transport, sender, at, settler, zcash, keys, quotes: `http://localhost:${PORT}`, say });
void zcashReady.then(async () => {
  for (;;) {
    const last = await insist('BNB testnet', () => walker.last());
    if ((!last || Date.now() - last.made > DAY) && !busy()) {
      await walker.walk().catch(async (error: Error) => {
        // Every trip takes some test ZEC, so one that went wrong is not tried again right away.
        say(`its own trip: ${why(error)}`);
        await pause(4 * 60 * MINUTE);
      });
    }
    await pause(3 * MINUTE);
  }
});
