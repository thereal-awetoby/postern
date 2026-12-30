import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faultOf, faultOfZcash, seenBefore, tieOf, twin } from '../src/check.ts';
import { tooSmall, type Book, type Wallet } from '../src/book.ts';
import { cost, most, plan } from '../src/plan.ts';
import { open, shielded } from '../src/zcash.ts';

const HOUR = 36e5;
const address = '0x52908400098527886E0F7030069857D2E4169EE7';
const payments: Book['payments'] = [{ id: '1', usd: 1_450, token: 'USDT', at: 0, gone: 1 }];
const book = { address, payments, wallets: [] as Wallet[], doors: [] as string[] } as Book;
const now = Date.UTC(2026, 11, 24);
const random = (max: number) => Math.random() * max;

test('parts are round, in order, and leave less than $10 behind', () => {
  for (let i = 0; i < 20_000; i++) {
    const usd = random(i % 2 ? 300 : 20_000);
    const hours = 6 * Math.floor(random(13));
    const parts = plan(usd, hours, [], now);
    const sum = parts.reduce((n, p) => n + p.usd, 0);
    assert.ok(sum <= usd && usd - sum < 10, `${usd} became ${sum}`);
    assert.ok(parts.every((p) => p.usd > 0 && p.usd % 10 === 0));
    assert.ok(parts.every((p, k) => p.at >= (parts[k - 1]?.at ?? now)));
    if (hours >= 24) assert.ok(parts.every((p) => p.at < now + hours * HOUR));
  }
});

test('parts for one wallet stay an hour away from parts for another, and in order', () => {
  for (let i = 0; i < 20_000; i++) {
    const others = Array.from({ length: Math.floor(random(12)) }, () => now + random(72 * HOUR));
    const parts = plan(10 + random(5_000), 6 + 6 * Math.floor(random(12)), others, now);
    for (const p of parts) for (const at of others) assert.ok(Math.abs(p.at - at) >= HOUR);
    assert.ok(parts.every((p, k) => p.at - (parts[k - 1]?.at ?? now) >= HOUR / 3));
  }
});

test('the most that can be sent leaves room for the fees', () => {
  for (let i = 0; i < 20_000; i++) {
    const balance = random(i % 2 ? 60 : 9_000);
    for (const hours of [0, 72]) {
      const parts = plan(most(balance, hours), hours, [], now);
      const spent = parts.reduce((n, p) => n + p.usd, 0) + cost(parts);
      assert.ok(spent <= balance, `${spent} of ${balance}`);
      assert.ok(balance - spent < 10.7, `${spent} of ${balance}`);
    }
  }
});

test('a payment whose fee is above the limit waits for more', () => {
  const at = (usd: number, cost: number) => tooSmall({ payments: [{ usd, token: 'USDT' }], door: { cost } } as Book, { usd, token: 'USDT' } as Book['payments'][number]);
  assert.deepEqual([at(5, 3), at(7, 3), at(10, 2), at(15, 2), at(20, 1), at(40, 1)], [true, false, true, false, true, false]);
  const two = { payments: [{ usd: 20, token: 'USDT' }, { usd: 20, token: 'USDT' }], door: { cost: 1 } } as Book;
  assert.equal(tooSmall(two, two.payments[0]), false);
});

test('money never goes back to the address people know', () => {
  assert.match(faultOf(address, book)!, /back where it started/);
  assert.match(faultOf(address.toLowerCase(), book)!, /back where it started/);
  assert.equal(faultOf('0xE58D16BA90C7f2430dE4b8a17F5c639d02EB74C1', book), null);
  assert.match(faultOf('0xE58D16BA90C7f2430dE4b8a17F5c639d02EB74C2', book)!, /not a BNB address/);
});

test('a total close to a payment that came in is pointed out', () => {
  assert.equal(twin(1_450, payments)?.usd, 1_450);
  assert.equal(twin(1_410, payments)?.usd, 1_450);
  assert.equal(twin(1_300, payments), undefined);
});

// Addresses from github.com/zcash/zcash-test-vectors, named by what is bundled in them.
const orchard = 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0';
// The same one, written for the test network.
const test1 = 'utest1nvzd4wf8mxnext5mze9rzqc8feq2wpv27fdl396yy5lwaq6q6f3q6tnzw2h2ujtsgn9mnvgf6w9u7d4aq2dpxtnxespwlhyzavz9jujt';
const withPublic = 'u1snf9yr883aj2hm8pksp9aymnqdwzy42rpzuffevj35hhxeckays5pcpeq7vy2mtgzlcuc4mnh9443qnuyje0yx6h59angywka4v2ap6kchh2j96ezf9w0c0auyz3wwts2lx5gmk2sk9';
const noOrchard = 'u1l8xunezsvhq8fgzfl7404m450nwnd76zshscn6nfys7vyz2ywyh4cc5daaq0c7q2su5lqfh23sp7fkf3kt27ve5948mzpfdvckzaect2jtte308mkwlycj2u0eac077wu70vqcetkxf';

test('only the shielded part of a Zcash address is kept', () => {
  assert.deepEqual(shielded(orchard), { address: orchard, trimmed: false });
  assert.deepEqual([...open(withPublic)!.keys()], [0, 3]);
  const kept = shielded(withPublic)!;
  assert.ok(kept.trimmed);
  assert.deepEqual([...open(kept.address)!], [[3, open(withPublic)!.get(3)]]);
});

test('a Zcash address that would show the money is refused', () => {
  assert.equal(faultOfZcash(orchard, book), null);
  assert.match(faultOfZcash('t1Rv4exT7bqhZqi2j7xz8bUHDMxwosrjADU', book)!, /public/);
  assert.match(faultOfZcash(noOrchard, book)!, /arrive in public/);
  assert.match(faultOfZcash('zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9sly', book)!, /starts with u1/);
  assert.match(faultOfZcash(orchard, book, true)!, /start with utest1/);
  assert.equal(faultOfZcash(test1, book, true), null);
  assert.match(faultOfZcash(test1, book)!, /starts with u1/);
  for (let i = 2; i < orchard.length; i++) {
    const typo = orchard.slice(0, i) + (orchard[i] === 'q' ? 'p' : 'q') + orchard.slice(i + 1);
    assert.match(faultOfZcash(typo, book)!, /typo/);
  }
});

test('a wallet that gives its owner away is pointed out', () => {
  const payer = '0x91C2A7F04e5B6D3C8f9017ab2C44d8E6750103aF';
  const paid = { ...book, payments: [{ ...payments[0], from: payer }] };
  const wallet = (change: Partial<Wallet>) => ({ address, coming: [], came: [], ...change }) as unknown as Wallet;
  assert.match(tieOf(wallet({ address: payer.toLowerCase() }), paid)!, /has paid your known address/);
  assert.match(tieOf(wallet({ used: true }), paid)!, /used before/);
  assert.equal(tieOf(wallet({ used: false }), paid), undefined);
  assert.equal(tieOf(wallet({}), paid), undefined);
});

test('a Zcash address is never seen next to both the door and a payout, or next to two wallets', () => {
  const kept = shielded(withPublic)!.address;
  const known = { ...book, doors: [orchard], wallets: [{ id: 'one', refund: kept }, { id: 'two' }] } as Book;
  assert.equal(seenBefore(orchard, known, 'one'), 'door');
  assert.equal(seenBefore(kept, known, 'two'), 'wallet');
  assert.equal(seenBefore(kept, known, 'one'), null);
  assert.equal(seenBefore(test1, known, 'two'), null);
  // The same goes for the door, also when a public address is bundled in with the one from the payout.
  assert.match(faultOfZcash(withPublic, known)!, /took part in a payout/);
  assert.equal(faultOfZcash(orchard, known), null);
});
