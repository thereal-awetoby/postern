import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, getAddress, numberToHex, pad, parseAbiParameters, zeroAddress, type Hex, type PublicClient } from 'viem';
import { posternAbi, type Deployment } from '../../app/src/lib/testnet.ts';
import { Events } from '../src/events.ts';

const folder = mkdtempSync(join(tmpdir(), 'postern-'));
after(() => rmSync(folder, { recursive: true }));

const SINCE = 151_675_480n;
const at = { postern: '0x33B568fB275543d1bf792113E83542A8C69a3B55', since: Number(SINCE) } as Partial<Deployment> as Deployment;
const [a, b, first, second] = [1n, 2n, 3n, 4n].map((n) => getAddress(pad(numberToHex(n), { size: 20 })));

/** What is in the data of each event, and not in its topics. */
const DATA: Record<string, string> = { Opened: 'string, address, uint16, uint128, uint256', Closed: 'uint256', Moved: 'uint256, address, uint256' };

/** An event the way a node gives it. */
const log = (after: bigint, eventName: 'Opened' | 'Closed' | 'Moved', owner: Hex, ...data: unknown[]) => ({
  address: at.postern,
  blockNumber: SINCE + after,
  transactionHash: pad(numberToHex(after)),
  topics: encodeEventTopics({ abi: posternAbi, eventName, args: { owner, token: zeroAddress } }),
  data: encodeAbiParameters(parseAbiParameters(DATA[eventName]), data),
});
const chain = [
  log(138n, 'Opened', a, 'utest1one', zeroAddress, 300, 5n, 0n),
  log(9_000n, 'Moved', a, 15n, first, 0n),
  log(20_000n, 'Opened', a, 'utest1two', zeroAddress, 300, 5n, 0n),
  log(30_000n, 'Closed', a, 0n),
  log(39_990n, 'Opened', b, 'utest1three', zeroAddress, 300, 5n, 0n),
  log(40_000n, 'Moved', b, 15n, second, 0n),
];

/** The nodes of BNB testnet are like this: they answer for a few blocks at once, and none looks beyond its own last block. */
function node(most: bigint, { behind = 0n, fails = (_: number): boolean => false } = {}) {
  const the = { head: SINCE + 40_000n, asked: 0 };
  const client = {
    getBlockNumber: async () => the.head,
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
      if (fails(++the.asked)) throw new Error('403 Forbidden');
      if (toBlock - fromBlock >= most) throw new Error(`limited to ${most} blocks`);
      if (toBlock > the.head - behind) throw new Error('block range extends beyond current head block');
      return chain.filter(({ blockNumber: n }) => n >= fromBlock && n <= toBlock);
    },
  };
  return Object.assign(the, { client: client as unknown as PublicClient });
}

/** What there is to know when all of it was read. */
function whole(events: Events) {
  assert.deepEqual([...events.doors], [[b, 'utest1three']]);
  assert.deepEqual([...events.moves], [[first, pad(numberToHex(9_000))], [second, pad(numberToHex(40_000))]]);
  assert.equal(events.next, SINCE + 40_001n);
}

test('after a break, one node gives the old blocks in long stretches and any other the newest', async () => {
  const [near, far] = [node(100n), node(10_000n, { behind: 3n })];
  const events = new Events(near.client, at, { far: far.client });
  await events.read();
  whole(events);
  assert.ok(far.asked < 6 && near.asked < 12, `${far.asked} and ${near.asked} questions`);

  // From then on there are only a few new blocks each time.
  [near.head, near.asked] = [near.head + 75n, 0];
  await events.read();
  assert.deepEqual([events.next, near.asked, events.moves.size], [near.head + 1n, 2, 2]);
});

test('without that node it takes small steps', async () => {
  const [near, far, said] = [node(100n), node(10_000n, { fails: () => true }), [] as string[]];
  const events = new Events(near.client, at, { far: far.client, say: (line) => said.push(line) });
  await events.read();
  whole(events);
  assert.equal(far.asked, 1);
  assert.deepEqual(said, ['old blocks are read in small steps: 403 Forbidden']);
});

test('nodes that stop answering half way cost no more than the last few steps', async () => {
  const near = node(100n, { fails: (n) => n % 100 === 0 });
  const events = new Events(near.client, at);
  for (let tries = 0; events.next <= near.head; tries++) {
    assert.ok(tries < 6);
    await events.read().catch(() => {});
  }
  whole(events);
  assert.ok(near.asked < 500, `${near.asked} questions`);
});

test('a new start goes on where the last one stopped', async () => {
  const file = join(folder, 'events.json');
  const near = node(100n);
  await new Events(near.client, at, { file }).read();
  near.asked = 0;
  const again = new Events(near.client, at, { file });
  whole(again);
  near.head += 200n;
  await again.read();
  assert.equal(near.asked, 3);

  // A file that is broken, or about another contract, is of no use.
  assert.equal(new Events(near.client, { ...at, postern: a }, { file }).next, SINCE);
  writeFileSync(file, '{"postern":"0x33B568fB2755');
  const anew = new Events(near.client, at, { file });
  assert.equal(anew.next, SINCE);
  near.head -= 200n;
  await anew.read();
  whole(anew);
});
