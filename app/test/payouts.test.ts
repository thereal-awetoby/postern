import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faultOf, faultOfZcash, twin } from '../src/check.ts';
import { plan } from '../src/plan.ts';
import { sample } from '../src/sample.ts';
import { open, shielded } from '../src/zcash.ts';

const HOUR = 36e5;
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

test('money never goes back to the address people know', () => {
  assert.match(faultOf(sample.address, sample)!, /back where it started/);
  assert.match(faultOf(sample.address.toLowerCase(), sample)!, /back where it started/);
  assert.equal(faultOf('0xE58D16BA90C7f2430dE4b8a17F5c639d02EB74C1', sample), null);
  assert.match(faultOf('0xE58D16BA90C7f2430dE4b8a17F5c639d02EB74C2', sample)!, /not a BNB address/);
});

test('a total close to a payment that came in is pointed out', () => {
  assert.equal(twin(1_450, sample.payments)?.usd, 1_450);
  assert.equal(twin(1_410, sample.payments)?.usd, 1_450);
  assert.equal(twin(1_300, sample.payments), undefined);
});

// Addresses from github.com/zcash/zcash-test-vectors, named by what is bundled in them.
const orchard = 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0';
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
  assert.equal(faultOfZcash(orchard), null);
  assert.match(faultOfZcash('t1Rv4exT7bqhZqi2j7xz8bUHDMxwosrjADU')!, /public/);
  assert.match(faultOfZcash(noOrchard)!, /arrive in public/);
  assert.match(faultOfZcash('zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9sly')!, /starts with u1/);
  for (let i = 2; i < orchard.length; i++) {
    const typo = orchard.slice(0, i) + (orchard[i] === 'q' ? 'p' : 'q') + orchard.slice(i + 1);
    assert.match(faultOfZcash(typo)!, /typo/);
  }
});
