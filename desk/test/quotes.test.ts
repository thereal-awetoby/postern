import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { hexToBytes } from 'viem';
import { signedText, ZEC } from '../../app/src/lib/near.ts';
import { keysFrom } from '../src/keys.ts';
import { answer, Refused } from '../src/quotes.ts';

const keys = keysFrom(`0x${'11'.repeat(32)}`);
const request = {
  swapType: 'EXACT_INPUT',
  slippageTolerance: 100,
  originAsset: 'testnet:usdt',
  destinationAsset: ZEC,
  amount: String(10n * 10n ** 18n),
  refundTo: '0x52908400098527886E0F7030069857D2E4169EE7',
  recipient: 'utest1nvzd4wf8mxnext5mze9rzqc8feq2wpv27fdl396yy5lwaq6q6f3q6tnzw2h2ujtsgn9mnvgf6w9u7d4aq2dpxtnxespwlhyzavz9jujt',
};
const ask = (change = {}, now?: number) => answer({ ...request, ...change }, ['testnet:usdt'], 700, keys, now);

test('a quote is signed the way NEAR signs its own', () => {
  const quote = ask();
  const hash = base58.encode(sha256(new TextEncoder().encode(signedText(quote))));
  const signature = base58.decode(quote.signature.replace('ed25519:', ''));
  assert.ok(ed25519.verify(signature, new TextEncoder().encode(hash), hexToBytes(keys.quotesPublic)));
});

test('$10 comes out as a little less in ZEC', () => {
  const { quote } = ask();
  assert.equal(quote.amountInFormatted, '10.0');
  assert.equal(quote.amountOut, '1409285'); // (10 - 0.35% - $0.10) / 700
  assert.equal(quote.minAmountOut, '1395192'); // 1% less
  assert.equal(Number(quote.amountOutUsd).toFixed(2), '9.86');
});

test('each quote is paid at its own address, which the desk can work out again', () => {
  const now = Date.now();
  const deposits = [ask({}, now), ask({}, now + 1), ask({ amount: '2000000000000000000' }, now)].map((q) => q.quote.depositAddress);
  assert.equal(new Set(deposits).size, 3);
  assert.equal(keys.deposit(`${new Date(now).toISOString()} ${request.refundTo} ${request.amount}`).address, deposits[0]);
});

test('the desk says no to what it cannot do', () => {
  const bad = [
    { originAsset: 'testnet:bnb' },
    { destinationAsset: 'nep141:wrap.near' },
    { swapType: 'EXACT_OUTPUT' },
    { refundTo: 'me' },
    { recipient: 'tmGys6dBuEGjch5LFnhdo5gpSa7jiNRWse6' },
    { recipient: 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0' },
    { slippageTolerance: 5001 },
    { amount: '0' },
    { amount: '1.5' },
    { amount: '999999999999999999' },
    { amount: '50000000000000000001' },
    { amount: undefined },
  ];
  for (const change of bad) assert.throws(() => ask(change), Refused, JSON.stringify(change));
});
