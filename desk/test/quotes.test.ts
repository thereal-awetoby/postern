import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { hexToBytes } from 'viem';
import { signedText, ZEC } from '../../app/src/lib/near.ts';
import { keysFrom } from '../src/keys.ts';
import { answer, FEE, readMemo, Refused } from '../src/quotes.ts';

const keys = keysFrom('a secret that is only good for these tests');
const request = {
  swapType: 'EXACT_INPUT',
  slippageTolerance: 100,
  originAsset: 'testnet:usdt',
  destinationAsset: ZEC,
  amount: String(10n * 10n ** 18n),
  refundTo: '0x52908400098527886E0F7030069857D2E4169EE7',
  recipient: 'utest1nvzd4wf8mxnext5mze9rzqc8feq2wpv27fdl396yy5lwaq6q6f3q6tnzw2h2ujtsgn9mnvgf6w9u7d4aq2dpxtnxespwlhyzavz9jujt',
};
const zcashAddress = request.recipient;
const ask = (change = {}, now?: number) => answer({ ...request, ...change }, { dollars: [{ id: 'testnet:usdt', name: 'USDT' }], zecPrice: 700, zcashAddress, keys }, now);
const back = { swapType: 'EXACT_OUTPUT', originAsset: ZEC, destinationAsset: 'testnet:usdt', refundTo: request.recipient, recipient: '0x9C04E17Ba62d5F3308CD91e47aB0f86C25D341Fa' };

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

test('on the way back the amount is exact, and the memo says what the ZEC is for', () => {
  const { quote } = ask(back);
  assert.equal(quote.amountOutFormatted, '10.0');
  assert.equal(quote.amountInFormatted, '0.01447925'); // (10 + $0.10) / 99.65% / 700
  assert.match(quote.depositMemo!, /^Postern pays 10 USDT to 0x9C04E17Ba62d5F3308CD91e47aB0f86C25D341Fa on BNB testnet for 0\.01447925 ZEC\. Quote \d+ [0-9a-f]{20}$/);
  assert.deepEqual(readMemo(quote.depositMemo!, keys), { token: 'USDT', to: back.recipient, units: 10n ** 19n, zatoshis: 1447925, dollars: '10' });
});

test('a memo the desk did not write is worth nothing', () => {
  const memo = ask(back).quote.depositMemo!;
  for (const wrong of ['', 'hello', memo.slice(0, -1), memo.replace('pays 10 ', 'pays 50 '), memo.replace('0x9C04', '0x9C05'), memo.replace('for 0.01', 'for 0.00'), `${memo} `]) assert.equal(readMemo(wrong, keys), null, wrong);
  assert.equal(readMemo(memo, keysFrom('another desk with a secret of its own')), null);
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
    { ...back, swapType: 'EXACT_INPUT' },
    { ...back, recipient: request.recipient },
    { ...back, refundTo: request.refundTo },
    { ...back, destinationAsset: 'testnet:usdc' },
  ];
  for (const change of bad) assert.throws(() => ask(change), Refused, JSON.stringify(change));
});

test('it promises no ZEC that it does not have', () => {
  const out = Number(ask().quote.amountOut);
  const with_ = (free: number, change = {}) => answer({ ...request, ...change }, { dollars: [{ id: 'testnet:usdt', name: 'USDT' }], zecPrice: 700, free, zcashAddress, keys });
  assert.throws(() => with_(out + FEE - 1), /no test ZEC left/);
  assert.equal(Number(with_(out + FEE).quote.amountOut), out);
  // Whoever brings ZEC is always welcome.
  assert.ok(with_(0, back));
});
