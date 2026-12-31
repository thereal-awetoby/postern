import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { concat, createPublicClient, createWalletClient, encodeFunctionData, http, pad, parseEther, zeroAddress, type Address, type Hex, type PublicClient } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { askForQuote, askForReturn, forContract } from '../../app/src/lib/near.ts';
import { covered, read, signersOf, write } from '../../app/src/proof.ts';
import { bscTestnet, dollarAbi, historyOf, posternAbi, rulesOf, type Deployment } from '../../app/src/lib/testnet.ts';
import { DEPLOYING, deployContracts, findContracts, stock } from '../src/contract.ts';
import { desk } from '../src/desk.ts';
import { Events } from '../src/events.ts';
import { keysFrom } from '../src/keys.ts';
import { Mover } from '../src/mover.ts';
import { sender as from } from '../src/send.ts';
import { GAS, LITTLE, Settler, type Shielded } from '../src/settle.ts';
import { site } from '../src/site.ts';
import { Walker } from '../src/walker.ts';
import type { Note, Payment } from '../src/zcash.ts';

// The whole way out on a private copy of the chain, with the real contracts.
const contracts = fileURLToPath(new URL('../../contracts', import.meta.url));
const skip = spawnSync('anvil', ['--version']).error ? 'needs Foundry, see getfoundry.sh' : false;

const folder = mkdtempSync(join(tmpdir(), 'postern-'));
const SCRIPT = 'open();'.repeat(99);

const free = createServer().listen(0);
const { port } = free.address() as AddressInfo;
free.close();

const ZCASH = 'utest1nvzd4wf8mxnext5mze9rzqc8feq2wpv27fdl396yy5lwaq6q6f3q6tnzw2h2ujtsgn9mnvgf6w9u7d4aq2dpxtnxespwlhyzavz9jujt';
const WALKER = 'utest1ayyztjlj8rr9878v2yg9f0hxdtfgck4lekccw4lfv9nymm30vvlkrqjux27rgzx24kvlf65xsudlayxcsmsugcpe0l3esyrq2v0k6c5r';
const transport = http(`http://127.0.0.1:${port}`, { retryCount: 0 });
const client = createPublicClient({ chain: bscTestnet, transport, pollingInterval: 50 }) as PublicClient;
const wallet = (addressIndex: number) => createWalletClient({ account: mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex }), chain: bscTestnet, transport });
const [deployer, owner, other] = [wallet(0), wallet(1), wallet(2)];
const keys = keysFrom('a secret that is only good for these tests');
const sender = from(client, createWalletClient({ account: keys.bnb, chain: bscTestnet, transport }));

/** Stands in for the Zcash side: payments are in a block as soon as they are made. */
class Shield implements Shielded {
  address = ZCASH;
  paid: (Note & { to: string })[] = [];
  got: Note[] = [];
  async sync() {}
  has = 1e8;
  walker = 0;
  balance = async (of = 'desk') => {
    const has = of === 'desk' ? this.has : this.walker;
    return { total: has, spendable: has };
  };
  fresh = async (of = 'desk') => (of === 'desk' ? ZCASH : WALKER);
  async send(payments: Payment[], from = 'desk') {
    const txid = String(this.paid.length + this.got.length + 1).padStart(64, '0');
    const notes = payments.map((p) => ({ ...p, txid, mined: true }));
    // Only the walker's ZEC is followed here. Everyone else's is gone once it is paid.
    for (const { to, zatoshis } of notes) this.walker += (to === WALKER ? zatoshis : 0) - (from === 'desk' ? 0 : zatoshis);
    if (from === 'desk') this.paid.push(...notes);
    else this.got.push(...notes);
    return txid;
  }
  sent = () => this.paid;
  received = () => this.got;
}
const zcash = new Shield();

let anvil: ChildProcess;
let at: Deployment;
let service: string;
let events: Events;
let mover: Mover;
let settler: Settler;
let server: ReturnType<typeof desk>['server'];
const said: string[] = [];

const done = async (hash: Hex) => assert.equal((await client.waitForTransactionReceipt({ hash })).status, 'success');
const holds = (token: Address, who: Address) => client.readContract({ address: token, abi: dollarAbi, functionName: 'balanceOf', args: [who] });
const post = async (path: string, body: object) => {
  const response = await fetch(service + path, { method: 'POST', body: JSON.stringify(body) });
  return { status: response.status, ...((await response.json()) as { hash?: Hex; message?: string }) };
};
const statusOf = async (query: Record<string, string>) => (await fetch(`${service}/v0/status?${new URLSearchParams(query)}`)).json() as Promise<{ status: string; swapDetails: { destinationChainTxHashes: { hash: string }[] } }>;
const round = async () => {
  await events.read();
  await mover.round();
};
const history = async (who: Address) => (await Array.fromAsync(historyOf(client, at.postern, who, (await rulesOf(client, at.postern, who)).last))).flatMap((h) => h.events);

before(async () => {
  if (skip) return;
  assert.equal(spawnSync('forge', ['build', '--root', contracts], { stdio: 'inherit' }).status, 0);
  anvil = spawn('anvil', ['--silent', '--chain-id', '97', '--port', String(port)]);
  while (!(await client.getChainId().catch(() => 0))) await new Promise((r) => setTimeout(r, 50));

  // The desk deploys with its first transaction, and finds the contracts again after a restart.
  await done(await deployer.sendTransaction({ to: keys.bnb.address, value: parseEther('0.05') }));
  assert.equal(await findContracts(client, keys), null);
  await deployContracts(client, createWalletClient({ account: keys.bnb, chain: bscTestnet, transport }), keys);
  await assert.rejects(deployContracts(client, deployer, keys), /new secret/);
  at = (await findContracts(client, keys))!;
  assert.equal(await findContracts(client, keysFrom('another desk with a secret of its own')), null);
  const [hash] = (await client.getBlock({ blockNumber: BigInt(at.since) })).transactions;
  const { gasUsed } = await client.getTransactionReceipt({ hash });
  assert.ok(gasUsed < DEPLOYING && DEPLOYING < 16_777_216n, 'one transaction can not use more');
  const { bytecode } = JSON.parse(readFileSync(join(contracts, 'out/TestNetwork.sol/TestNetwork.json'), 'utf8'));
  assert.ok((await client.getTransaction({ hash })).input.startsWith(bytecode.object), 'the desk compiles what Foundry compiles');

  await stock(client, sender, at);
  events = new Events(client, at);
  settler = new Settler({ client, sender, at, events, keys, zcash });
  mkdirSync(join(folder, 'site/assets'), { recursive: true });
  writeFileSync(join(folder, 'secret.html'), 'nobody should read this');
  writeFileSync(join(folder, 'site/index.html'), '<h1>Postern</h1>');
  writeFileSync(join(folder, 'site/proof.html'), '<h1>Proof</h1>');
  writeFileSync(join(folder, 'site/card.jpg'), 'a picture');
  writeFileSync(join(folder, 'site/assets/app.js'), SCRIPT);
  writeFileSync(join(folder, 'site/assets/app.js.br'), brotliCompressSync(SCRIPT));
  const front = desk({ client, sender, keys, page: async () => 'hello', files: site(join(folder, 'site')), price: async () => 700 });
  front.start({ at, settler, zcashAddress: () => zcash.address });
  ({ server } = front);
  await new Promise<void>((ready) => server.listen(0, ready));
  service = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mover = new Mover({ client, sender, at, events, quotes: service, largest: 50n, say: (line) => said.push(line) });
});

after(() => {
  server?.close();
  anvil?.kill();
  rmSync(folder, { recursive: true });
});

test('a payment to an open door ends up at the address the desk signed', { skip }, async () => {
  const [usdt] = at.dollars;
  const me = owner.account.address;
  await done(await owner.writeContract({ address: usdt.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, parseEther('100')] }));
  await done(await owner.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 300, parseEther('25')] }));

  assert.equal((await post('/pay', { to: me })).status, 200);
  assert.equal(await holds(usdt.address, me), parseEther('15'));
  assert.match((await post('/pay', { to: me })).message!, /every 15 seconds/i);

  await round();
  assert.equal(await holds(usdt.address, me), 0n);
  const [moved, opened] = await history(me);
  assert.ok(moved.eventName === 'Moved' && opened.eventName === 'Opened');
  assert.equal(opened.args.zcashAddress, ZCASH);
  assert.equal(await holds(usdt.address, moved.args.depositAddress), parseEther('15'));
  assert.equal((await statusOf({ depositAddress: moved.args.depositAddress })).status, 'PROCESSING');

  await events.read();
  await settler.round();
  await settler.round();
  assert.deepEqual(zcash.paid.map(({ to, zatoshis }) => ({ to, zatoshis })), [{ to: ZCASH, zatoshis: 2121071 }]); // once
  const { status, swapDetails } = await statusOf({ depositAddress: moved.args.depositAddress });
  assert.equal(status, 'SUCCESS');
  assert.equal(swapDetails.destinationChainTxHashes[0].hash, zcash.paid[0].txid);
});

test('ZEC with the memo of a quote comes back as test dollars, once', { skip }, async () => {
  const [, usdc] = at.dollars;
  const to = '0x1F77bc4e09A8d25376f1c0e94d6b3a8157C9e210';
  const { quote } = await askForReturn(service, { to: usdc.id, amount: parseEther('20'), owner: to, zcashAddress: ZCASH });
  const memo = quote.depositMemo!;
  assert.equal(quote.depositAddress, ZCASH);
  assert.equal((await statusOf({ depositAddress: ZCASH, depositMemo: memo })).status, 'PENDING_DEPOSIT');

  const note = { txid: 'a'.repeat(64), zatoshis: Number(quote.amountIn), memo, mined: true };
  zcash.got = [{ ...note, zatoshis: note.zatoshis - 1 }, { ...note, memo: 'thanks' }, { ...note, memo: memo.replace('pays 20', 'pays 50') }];
  await settler.round();
  assert.equal(await holds(usdc.address, to), 0n);

  zcash.got = [note, { ...note, txid: 'b'.repeat(64) }];
  await settler.round();
  // The same desk after it lost everything but its secret.
  const again = new Settler({ client, sender, at, events, keys, zcash });
  await again.round();
  assert.deepEqual(await again.payout(memo), await settler.payout(memo));
  assert.equal(await holds(usdc.address, to), parseEther('20'));
  assert.equal(await client.getBalance({ address: to }), LITTLE);
  assert.equal(zcash.paid.length, 1);
  const { status, swapDetails } = await statusOf({ depositAddress: ZCASH, depositMemo: memo });
  assert.equal(status, 'SUCCESS');
  assert.equal(swapDetails.destinationChainTxHashes[0].hash, (await again.payout(memo))!.hash);
});

test('what is over the daily limit stays until tomorrow', { skip }, async () => {
  const [usdt] = at.dollars;
  const me = owner.account.address;
  await done(await other.writeContract({ address: usdt.address, abi: dollarAbi, functionName: 'mint', args: [me, parseEther('40')] }));
  await round();
  await round();
  assert.equal(await holds(usdt.address, me), parseEther('30')); // 10 were left of 25
  assert.equal((await rulesOf(client, at.postern, me)).used, parseEther('25'));
  assert.equal((await history(me)).length, 3);
});

test('a door for one keeper, and a closed one, are left alone', { skip }, async () => {
  const [, usdc] = at.dollars;
  const me = other.account.address;
  await done(await other.writeContract({ address: usdc.address, abi: dollarAbi, functionName: 'mint', args: [me, parseEther('40')] }));
  await done(await other.writeContract({ address: usdc.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, parseEther('40')] }));
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, me, 300, parseEther('100')] }));
  await round();
  assert.equal(await holds(usdc.address, me), parseEther('40'));

  // By hand, the owner sends the same move.
  const quote = await askForQuote(service, { from: usdc.id, amount: parseEther('20'), owner: me, zcashAddress: ZCASH, maxCostBps: 300 });
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, usdc.address)] }));
  assert.equal(await holds(usdc.address, me), parseEther('20'));

  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 300, parseEther('100')] }));
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'close' }));
  await round();
  assert.equal(await holds(usdc.address, me), parseEther('20'));
  assert.deepEqual((await history(me)).map((e) => e.eventName), ['Closed', 'Opened', 'Moved', 'Opened']);
});

test('a swap that would cost more than the owner allows is not made, and is tried again later', { skip }, async () => {
  const [, usdc] = at.dollars;
  const me = other.account.address;
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 100, parseEther('100')] }));
  said.length = 0;
  await round();
  await round();
  assert.equal(said.length, 1);
  assert.match(said[0], /stays for now/);
  assert.equal(await holds(usdc.address, me), parseEther('20'));
});

test('a move the desk can not read does not hold up the others', { skip }, async () => {
  const [, usdc] = at.dollars;
  const me = other.account.address;
  const move = async (amount: string) => {
    const quote = await askForQuote(service, { from: usdc.id, amount: parseEther(amount), owner: me, zcashAddress: ZCASH, maxCostBps: 300 });
    return encodeFunctionData({ abi: posternAbi, functionName: 'move', args: [forContract(quote, usdc.address)] });
  };
  // A contract that drops the first word and passes on the rest.
  const relay = '0x00000000000000000000000000000000000be1a7';
  await client.request({ method: 'anvil_setCode' as never, params: [relay, concat(['0x6020360360205f375f5f602036035f3473', at.postern, '0x5af100'])] as never });
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 300, parseEther('100')] }));
  await done(await other.sendTransaction({ to: relay, data: concat([pad('0x'), await move('8')]), gas: 2_000_000n }));
  await done(await other.sendTransaction({ to: at.postern, data: await move('12') }));
  assert.equal(await holds(usdc.address, me), 0n);

  const before = zcash.paid.length;
  await events.read();
  await settler.round();
  const { quote } = await askForQuote(service, { from: usdc.id, amount: parseEther('12'), owner: me, zcashAddress: ZCASH, maxCostBps: 300 });
  assert.equal(zcash.paid.at(-1)!.zatoshis, Number(quote.amountOut));
  assert.ok(zcash.paid.length > before);
});

test('everyone who is waiting is paid in one Zcash transaction, and one that fails does not stop the rest', { skip }, async () => {
  const [, usdc] = at.dollars;
  const me = other.account.address;
  await done(await other.writeContract({ address: usdc.address, abi: dollarAbi, functionName: 'mint', args: [me, parseEther('60')] }));
  await done(await other.writeContract({ address: usdc.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, parseEther('60')] }));
  const moved = async (amount: string) => {
    const quote = await askForQuote(service, { from: usdc.id, amount: parseEther(amount), owner: me, zcashAddress: ZCASH, maxCostBps: 300 });
    await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, usdc.address)] }));
    return Number(quote.quote.amountOut);
  };
  const [a, b, c, d] = [await moved('10'), await moved('11'), await moved('12'), await moved('13')];
  await events.read();
  const { send } = zcash;
  const paid = () => zcash.paid.slice(-3).map((p) => p.zatoshis);

  // Enough for two of the four, then for none.
  zcash.has = a + b + 100_000;
  await settler.round();
  assert.deepEqual(paid().slice(1), [a, b]);
  assert.equal(zcash.paid.at(-1)!.txid, zcash.paid.at(-2)!.txid);
  zcash.has = c;
  await settler.round();
  assert.equal(paid().at(-1), b);

  // The tool refuses the third one on its own, and then only that one.
  zcash.has = 1e8;
  zcash.send = async (payments) => {
    if (payments.some((p) => p.zatoshis === c)) throw new Error('no');
    return send.call(zcash, payments);
  };
  await settler.round();
  assert.equal(paid().at(-1), b);
  await settler.round();
  assert.equal(paid().at(-1), d);
  delete (zcash as Partial<Shield>).send;
  await settler.round();
  assert.deepEqual(paid(), [b, d, c]);
});

test('old events are found on nodes that no longer search for them', { skip }, async () => {
  const pruned = { ...client, getLogs: async () => Promise.reject(new Error('pruned history unavailable')) } as unknown as PublicClient;
  // The second one also has a move that came through another contract.
  for (const { account } of [owner, other]) {
    const { last } = await rulesOf(client, at.postern, account.address);
    const seen = (await Array.fromAsync(historyOf(pruned, at.postern, account.address, last))).flatMap((h) => h.events);
    const names = (events: typeof seen) => events.map((e) => [e.eventName, e.blockNumber, e.transactionHash, e.args.previous]);
    assert.ok(seen.length >= 3);
    assert.deepEqual(names(seen), names(await history(account.address)));
  }
});

test('an address gets three test payments a day, and none that the desk has no ZEC for', { skip }, async (t) => {
  const [usdt] = at.dollars;
  const to = '0x51c40f3a7b2e9d8c6f10a4b35e7d92c8f6a1e08b';
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const pay = async () => {
    t.mock.timers.tick(16_000);
    return post('/pay', { to });
  };
  for (let i = 0; i < 3; i++) assert.equal((await pay()).status, 200);
  assert.match((await pay()).message!, /3 of 3 for today/);
  t.mock.timers.tick(864e5);

  zcash.has = 2e6;
  await settler.round();
  assert.match((await pay()).message!, /no test ZEC left/);
  const ask = (amount: string) => askForQuote(service, { from: usdt.id, amount: parseEther(amount), owner: to, zcashAddress: ZCASH, maxCostBps: 300 });
  await assert.rejects(ask('15'), /no test ZEC left/);
  assert.ok(await ask('6'));

  zcash.has = 1e8;
  await settler.round();
  assert.equal((await pay()).status, 200);
});

test('a site can ask where the contracts are, or load it with its own files', { skip }, async () => {
  assert.deepEqual(await (await fetch(`${service}/network`)).json(), at);
  const file = await fetch(`${service}/network.js`);
  assert.match(file.headers.get('content-type')!, /^text\/javascript/);
  const { default: facts } = await import(`data:text/javascript,${encodeURIComponent(await file.text())}`);
  assert.deepEqual(facts, { ...at, zec: 700 });
});

test('the site is at the same address, and nothing around it is', { skip }, async () => {
  const front = await fetch(service);
  assert.equal(await front.text(), '<h1>Postern</h1>');
  assert.equal(front.headers.get('x-frame-options'), 'SAMEORIGIN');
  const [small, plain] = await Promise.all(['br', 'gzip'].map((takes) => fetch(`${service}/assets/app.js`, { headers: { 'accept-encoding': takes } })));
  assert.deepEqual([small.headers.get('content-encoding'), plain.headers.get('content-encoding')], ['br', null]);
  assert.deepEqual([await small.text(), await plain.text()], [SCRIPT, SCRIPT]);
  assert.equal(await (await fetch(`${service}/desk`)).text(), 'hello');
  assert.equal((await fetch(`${service}/card.jpg`)).headers.get('content-type'), 'image/jpeg');
  for (const path of ['/proof.html', '/proof', '/proof?ours']) assert.equal(await (await fetch(service + path)).text(), '<h1>Proof</h1>', path);
  for (const path of ['/assets/app.js.br', '/assets', '/..%2fsecret.html', '/%2e%2e/secret.html', '/secret.html', '/secret']) assert.equal((await fetch(service + path)).status, 404, path);
});

test('a new wallet gets gas once', { skip }, async () => {
  const to = '0x9C04E17Ba62d5F3308CD91e47aB0f86C25D341Fa';
  assert.ok((await post('/gas', { to })).hash);
  assert.equal(await client.getBalance({ address: to }), GAS);
  assert.equal((await post('/gas', { to })).status, 400);
  assert.deepEqual(await post('/gas', { to: owner.account.address }), { status: 200 });
});

test('the desk makes a trip of its own, and leaves a proof of it on the chain', { skip }, async () => {
  const [usdt] = at.dollars;
  const walker = new Walker({ client, transport, sender, at, settler, zcash, keys, quotes: service, pause: 40 });
  assert.equal(await walker.last(), null);

  // The mover and the settler work on their own, as they do for everyone.
  let on = true;
  const working = (async () => {
    for (; on; await new Promise((r) => setTimeout(r, 40))) {
      await round();
      await settler.round();
    }
  })();
  const made = [];
  for (let i = 0; i < 2; i++) {
    const proof = (await walker.walk())!;
    assert.deepEqual(await walker.last(), read(write(proof)), 'the newest one is found on the chain');
    assert.deepEqual(await signersOf(proof), { known: true, wallet: true });
    assert.ok(covered(proof));
    assert.equal(proof.outs[0].quote.quoteRequest.recipient, proof.wallet);
    assert.equal(await holds(usdt.address, proof.wallet), parseEther('10'));
    assert.deepEqual([proof.ins[0].zcash, proof.outs[0].zcash].map((id) => id!.length), [64, 64]);
    made.push(proof);
  }
  on = false;
  await working;
  assert.equal(made[0].known, made[1].known);
  assert.notEqual(made[0].wallet, made[1].wallet, 'every trip ends in a new wallet');
  // What the first trip left over went back before the second one began.
  const [into, back] = [made[0].ins[0].zec * 1e8, Number(made[0].outs[0].quote.quote.amountIn)];
  assert.deepEqual(zcash.got.filter((n) => n.memo.startsWith('Left over')).map((n) => n.zatoshis), [Math.round(into) - back - 100_000]);

  // The last of the ZEC is for visitors.
  zcash.has = 1e6;
  assert.equal(await walker.walk(), null);
  zcash.has = 1e8;
});
