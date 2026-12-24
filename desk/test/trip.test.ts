import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseEther, zeroAddress, type Address, type Hex, type PublicClient } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { askForQuote, forContract } from '../../app/src/lib/near.ts';
import { bscTestnet, deployment, dollarAbi, historyOf, posternAbi, rulesOf, type Deployment } from '../../app/src/lib/testnet.ts';
import { desk } from '../src/desk.ts';
import { keysFrom } from '../src/keys.ts';
import { Mover } from '../src/mover.ts';
import { sender as from } from '../src/send.ts';

// The whole way out on a private copy of the chain, with the real contracts.
const contracts = fileURLToPath(new URL('../../contracts', import.meta.url));
const skip = spawnSync('anvil', ['--version']).error ? 'needs Foundry, see getfoundry.sh' : false;

const free = createServer().listen(0);
const { port } = free.address() as AddressInfo;
free.close();

const ZCASH = 'utest1nvzd4wf8mxnext5mze9rzqc8feq2wpv27fdl396yy5lwaq6q6f3q6tnzw2h2ujtsgn9mnvgf6w9u7d4aq2dpxtnxespwlhyzavz9jujt';
const transport = http(`http://127.0.0.1:${port}`, { retryCount: 0 });
const client = createPublicClient({ chain: bscTestnet, transport, pollingInterval: 50 }) as PublicClient;
const wallet = (addressIndex: number) => createWalletClient({ account: mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex }), chain: bscTestnet, transport });
const [deployer, owner, other] = [wallet(0), wallet(1), wallet(2)];
const keys = keysFrom(`0x${'22'.repeat(32)}`);
const sender = from(client, createWalletClient({ account: keys.bnb, chain: bscTestnet, transport }));

let anvil: ChildProcess;
let at: Deployment;
let service: string;
let mover: Mover;
let server: ReturnType<typeof desk>;
const said: string[] = [];

const done = async (hash: Hex) => assert.equal((await client.waitForTransactionReceipt({ hash })).status, 'success');
const holds = (token: Address, who: Address) => client.readContract({ address: token, abi: dollarAbi, functionName: 'balanceOf', args: [who] });
const post = async (path: string, body: object) => {
  const response = await fetch(service + path, { method: 'POST', body: JSON.stringify(body) });
  return { status: response.status, ...((await response.json()) as { hash?: Hex; message?: string }) };
};
const history = async (who: Address) => Array.fromAsync(historyOf(client, at.postern, who, (await rulesOf(client, at.postern, who)).last));

before(async () => {
  if (skip) return;
  assert.equal(spawnSync('forge', ['build', '--root', contracts], { stdio: 'inherit' }).status, 0);
  anvil = spawn('anvil', ['--silent', '--chain-id', '97', '--port', String(port)]);
  while (!(await client.getChainId().catch(() => 0))) await new Promise((r) => setTimeout(r, 50));

  const { abi, bytecode } = JSON.parse(readFileSync(`${contracts}/out/TestNetwork.sol/TestNetwork.json`, 'utf8'));
  const hash = await deployer.deployContract({ abi, bytecode: bytecode.object, args: [keys.quotesPublic] });
  const receipt = await client.waitForTransactionReceipt({ hash });
  assert.ok(receipt.gasUsed < 16_777_216n, 'the most gas one transaction can use');
  at = await deployment(client, receipt.contractAddress!);

  await done(await deployer.sendTransaction({ to: keys.bnb.address, value: parseEther('0.02') }));
  await sender.write({ address: at.dollars[0].address, abi: dollarAbi, functionName: 'mint', args: [sender.address, parseEther('1000')] });
  server = desk({ client, sender, at, keys, zecPrice: async () => 700 });
  await new Promise<void>((ready) => server.listen(0, ready));
  service = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mover = new Mover({ client, sender, at, quotes: service, largest: 50n, say: (line) => said.push(line) });
});

after(() => {
  server?.close();
  anvil?.kill();
});

test('a payment to an open door ends up at the address the desk signed', { skip }, async () => {
  const [usdt] = at.dollars;
  const me = owner.account.address;
  await done(await owner.writeContract({ address: usdt.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, parseEther('100')] }));
  await done(await owner.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 300, parseEther('25')] }));

  assert.equal((await post('/pay', { to: me })).status, 200);
  assert.equal(await holds(usdt.address, me), parseEther('10'));
  assert.match((await post('/pay', { to: me })).message!, /every 15 seconds/);

  await mover.round();
  assert.equal(await holds(usdt.address, me), 0n);
  const [moved, opened] = await history(me);
  assert.ok(moved.eventName === 'Moved' && opened.eventName === 'Opened');
  assert.equal(opened.args.zcashAddress, ZCASH);
  assert.equal(await holds(usdt.address, moved.args.depositAddress), parseEther('10'));
  const status = await (await fetch(`${service}/v0/status?depositAddress=${moved.args.depositAddress}`)).json();
  assert.deepEqual(status, { depositAddress: moved.args.depositAddress, status: 'PROCESSING' });
});

test('what is over the daily limit stays until tomorrow', { skip }, async () => {
  const [usdt] = at.dollars;
  const me = owner.account.address;
  await done(await other.writeContract({ address: usdt.address, abi: dollarAbi, functionName: 'mint', args: [me, parseEther('40')] }));
  await mover.round();
  await mover.round();
  assert.equal(await holds(usdt.address, me), parseEther('25')); // 15 were left of 25
  assert.equal((await rulesOf(client, at.postern, me)).used, parseEther('25'));
  assert.equal((await history(me)).length, 3);
});

test('a door for one keeper, and a closed one, are left alone', { skip }, async () => {
  const [, usdc] = at.dollars;
  const me = other.account.address;
  await done(await other.writeContract({ address: usdc.address, abi: dollarAbi, functionName: 'mint', args: [me, parseEther('40')] }));
  await done(await other.writeContract({ address: usdc.address, abi: dollarAbi, functionName: 'approve', args: [at.postern, parseEther('40')] }));
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, me, 300, parseEther('100')] }));
  await mover.round();
  assert.equal(await holds(usdc.address, me), parseEther('40'));

  // By hand, the owner sends the same move.
  const quote = await askForQuote(service, { from: usdc.id, amount: parseEther('20'), owner: me, zcashAddress: ZCASH, maxCostBps: 300 });
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'move', args: [forContract(quote, usdc.address)] }));
  assert.equal(await holds(usdc.address, me), parseEther('20'));

  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 300, parseEther('100')] }));
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'close' }));
  await mover.round();
  assert.equal(await holds(usdc.address, me), parseEther('20'));
  assert.deepEqual((await history(me)).map((e) => e.eventName), ['Closed', 'Opened', 'Moved', 'Opened']);
});

test('a swap that would cost more than the owner allows is not made, and is tried again later', { skip }, async () => {
  const [, usdc] = at.dollars;
  const me = other.account.address;
  await done(await other.writeContract({ address: at.postern, abi: posternAbi, functionName: 'open', args: [ZCASH, zeroAddress, 100, parseEther('100')] }));
  said.length = 0;
  await mover.round();
  await mover.round();
  assert.equal(said.length, 1);
  assert.match(said[0], /stays for now/);
  assert.equal(await holds(usdc.address, me), parseEther('20'));
});

test('a new wallet gets gas once', { skip }, async () => {
  const to = '0x9C04E17Ba62d5F3308CD91e47aB0f86C25D341Fa';
  assert.ok((await post('/gas', { to })).hash);
  assert.equal(await client.getBalance({ address: to }), parseEther('0.001'));
  assert.equal((await post('/gas', { to })).status, 400);
  assert.deepEqual(await post('/gas', { to: owner.account.address }), { status: 200 });
});
