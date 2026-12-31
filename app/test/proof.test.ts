import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base58 } from '@scure/base';
import { zeroAddress, type Hash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Book, Wallet } from '../src/book.ts';
import type { SignedQuote } from '../src/lib/near.ts';
import { claimFor, covered, read, signersOf, write, type Proof } from '../src/proof.ts';

const DAY = Date.UTC(2026, 11, 28);
const [known, wallet, other] = [0, 0, 0].map(() => privateKeyToAccount(generatePrivateKey()));
let last = 0;
const hash = () => `0x${(++last).toString(16).padStart(64, '0')}` as Hash;

const quote = (usd: number, zec: string, at: number) =>
  ({
    timestamp: new Date(at).toISOString(),
    signature: `ed25519:${base58.encode(new Uint8Array(64).fill(7))}`,
    quoteRequest: { recipient: wallet.address, refundTo: zeroAddress, slippageTolerance: 100, confidentiality: 'advanced', appFees: [] },
    quote: { amountIn: '1', minAmountIn: '1', amountOut: `${usd}`, minAmountOut: `${usd}`, refundFee: '1', withdrawFee: '1', timeEstimate: 60, amountOutFormatted: `${usd}`, amountInFormatted: zec },
  }) as SignedQuote;
const paid = (usd: number, zec: number, at: number) => ({ id: hash(), usd, token: 'USDT' as const, at, gone: at, trip: { bnb: hash(), zec } });
const came = (usd: number, zec: string, at: number) => ({ usd, at, came: hash(), left: { txid: hash().slice(2), memo: '', quote: quote(usd, zec, at) } });
const book = { address: known.address, payments: [paid(500, 0.7, DAY + 9), paid(100, 0.14, DAY + 3), paid(700, 1, DAY + 2), paid(60, 0.08, DAY + 1)] } as Book;
const savings = { address: wallet.address, holds: 'USDT', came: [came(200, '0.29', DAY + 8), came(600, '0.84', DAY + 5)] } as Wallet;

async function proof(by = { known, wallet }) {
  const claim = claimFor(book, savings, 'First Bank', DAY + 20);
  const { textOf } = await import('../src/proof.ts');
  const message = textOf(claim);
  return { ...claim, signed: { known: await by.known.signMessage({ message }), wallet: await by.wallet.signMessage({ message }) } } satisfies Proof;
}

test('a proof shows the payments right before the payouts, and no more than it takes', () => {
  const claim = claimFor(book, savings, 'First Bank');
  assert.deepEqual(claim.outs.map((o) => o.quote.quote.amountOut), ['600', '200']);
  // The first payout needs 0.84 ZEC: the 0.14 right before it and the 1 before that. They cover the second one too.
  assert.deepEqual(claim.ins.map((m) => m.usd), [700, 100]);
  assert.ok(covered(claim));
  assert.ok(claim.outs.every((o) => /^[\da-f]{64}$/.test(o.zcash!)));
  assert.ok(claim.ins.every((m) => m.zcash === undefined));
});

test('money that came back before enough had gone in is pointed out', () => {
  const early = { ...savings, came: [came(600, '0.84', DAY + 2)] } as Wallet;
  assert.ok(covered(claimFor(book, early, 'First Bank')));
  assert.ok(!covered(claimFor(book, { ...early, came: [came(900, '1.2', DAY + 4), ...early.came] }, 'First Bank')));
  assert.ok(!covered(claimFor(book, { ...early, came: [came(10, '0.01', DAY)] }, 'First Bank')));
});

test('a signature counts only under the text it was made for, and only from its own address', async () => {
  const good = await proof();
  assert.deepEqual(await signersOf(read(write(good))!), { known: true, wallet: true });
  assert.deepEqual(await signersOf({ ...good, reader: 'Second Bank' }), { known: false, wallet: false });
  assert.deepEqual(await signersOf({ ...good, ins: good.ins.map((m) => ({ ...m, usd: m.usd + 1 })) }), { known: false, wallet: false });
  assert.deepEqual(await signersOf({ ...good, signed: { known: good.signed.known } }), { known: true, wallet: false });
  assert.deepEqual(await signersOf(await proof({ known, wallet: other })), { known: true, wallet: false });
});

test('a file that is not a proof is refused, whatever is wrong with it', async () => {
  const good = JSON.parse(write(await proof()));
  assert.ok(read(JSON.stringify(good)));
  for (const text of ['', 'null', '[]', '{}', '{"postern":"proof"}', write(await proof()).slice(0, -5)]) assert.equal(read(text), null, text.slice(0, 20));
  const broken = (change: (p: typeof good) => void) => {
    const p = structuredClone(good);
    change(p);
    return read(JSON.stringify(p));
  };
  for (const key of Object.keys(good)) assert.equal(broken((p) => delete p[key]), null, key);
  assert.equal(broken((p) => (p.reader = 'First Bank\nand everyone else')), null);
  assert.equal(broken((p) => (p.known = 'javascript:alert(1)')), null);
  assert.equal(broken((p) => (p.ins[0].tx = { toString: '0x' })), null);
  assert.equal(broken((p) => (p.outs[0].quote.quote.amountOut = { html: '<b>' })), null);
  assert.equal(broken((p) => (p.outs[0].zcash = '../../elsewhere')), null);
  assert.equal(broken((p) => (p.outs[0].quote.quote.amountOut = '6e2')), null);
  assert.equal(broken((p) => (p.outs[0].quote.signature = 'ed25519:3')), null);
  assert.equal(broken((p) => (p.signed.known = '0x00')), null);
  // The same payment twice would make it look like more had gone in.
  assert.equal(broken((p) => p.ins.push(p.ins[0])), null);
  assert.equal(broken((p) => p.outs.push(p.outs[0])), null);
});
