import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventsBetween } from '../src/lib/testnet.ts';

/** A node that knows an event in every seventh block, and answers for `most` blocks at a time. */
const node = (most: bigint) => {
  const asked: bigint[] = [];
  return {
    asked,
    read: async (from: bigint, to: bigint) => {
      asked.push(to - from + 1n);
      if (to - from + 1n > most) throw new Error('query exceeds max block range');
      const found = [];
      for (let block = from; block <= to; block++) if (block % 7n === 0n) found.push(block);
      return found;
    },
  };
};

for (const [most, name] of [
  [10_000n, 'as many blocks as expected'],
  [3_000n, 'fewer'],
] as const)
  test(`every event is found once and in order, from a node that allows ${name}`, async () => {
    const { read, asked } = node(most);
    for (const [from, to] of [[0n, 0n], [5n, 95n], [1_234n, 11_233n], [1_234n, 11_234n], [100n, 123_456n]]) {
      const found = await eventsBetween(from, to, read);
      const all = [];
      for (let block = from; block <= to; block++) if (block % 7n === 0n) all.push(block);
      assert.deepEqual(found, all);
    }
    assert.ok(asked.every((n) => n <= 10_000n));
  });

test('a node that answers nothing is not asked for ever', async () => {
  const { read, asked } = node(0n);
  await assert.rejects(eventsBetween(0n, 1_000_000n, read));
  await new Promise((done) => setTimeout(done, 10));
  assert.ok(asked.length < 20, `${asked.length} questions`);
});
