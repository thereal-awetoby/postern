import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { ed25519 } from '@noble/curves/ed25519';
import { parseUnits } from 'viem';
import { askForQuote, askForReturn, signedText, ZEC, type SignedQuote } from '../../app/src/lib/near.ts';
import { partner } from '../src/partner.ts';
import { Refused, sign } from '../src/quotes.ts';

const KEY = 'a key of a partner';
const USDT = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';
const [owner, zcashAddress] = ['0x52908400098527886E0F7030069857D2E4169EE7', 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0'] as const;
const signer = ed25519.utils.randomPrivateKey();

/** Stands in for NEAR: anyone gets an ordinary quote, and a partner gets the confidential kinds it has. */
const near = { url: '', kinds: ['basic', 'advanced'], header: 'x-api-key', key: KEY, asked: [] as Record<string, unknown>[] };
let server: Server;
before(async () => {
  server = createServer(async (request, response) => {
    const reply = (status: number, body: object) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const body = JSON.parse((await Array.fromAsync(request)).join(''));
    const { confidentiality = 'public' } = body;
    near.asked.push(body);
    if (confidentiality !== 'public' && request.headers[near.header] !== near.key) return reply(401, { message: 'User authentication is required for confidential intent quotes' });
    if (confidentiality !== 'public' && !near.kinds.includes(confidentiality)) return reply(400, { message: 'not for these tokens' });
    // Its real answers have more fields than it signs.
    const quote = {
      timestamp: new Date().toISOString(),
      signature: '',
      quoteRequest: { ...body, confidentiality, insured: false, appFees: [] },
      quote: { amountIn: body.amount, amountOut: '2417589', depositAddress: owner },
    } as unknown as SignedQuote;
    reply(201, { ...quote, signature: sign(quote, signer) });
  });
  await new Promise<void>((ready) => server.listen(0, ready));
  near.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const ask = { from: USDT, amount: parseUnits('25', 18), owner, zcashAddress, maxCostBps: 300 };

test('a confidential quote takes a key, and nobody is given an ordinary one in its place', async () => {
  await assert.rejects(askForQuote(near.url, ask), /authentication is required/);
  await assert.rejects(askForReturn(near.url, { to: USDT, amount: ask.amount, owner, zcashAddress }), /authentication is required/);
  assert.equal((await askForQuote(near.url, { ...ask, confidentiality: 'public' })).quoteRequest.confidentiality, 'public');
  // A service that forgets what was asked for.
  const forgets = (async (url, init) => Response.json(await (await fetch(url, { ...init, body: String(init!.body).replace('advanced', 'public') })).json())) as typeof fetch;
  await assert.rejects(askForQuote(near.url, ask, forgets), /show that swap to everyone/);
});

test('the desk gets the most confidential kind that NEAR has for both ways', async () => {
  const { best } = partner(`${KEY}\n`, near.url);
  assert.equal(await best(), 'advanced');
  near.kinds = ['basic'];
  assert.equal(await best(), 'basic');
  near.kinds = [];
  await assert.rejects(best(), /NEAR answered 400, not for these tokens/);
  near.kinds = ['basic', 'advanced'];
  await assert.rejects(partner('an old key', near.url).best(), /NEAR answered 401/);
  assert.ok(near.asked.slice(-2).every((r) => r.dry === true));
});

test('it finds out how NEAR wants the key', async () => {
  Object.assign(near, { header: 'authorization', key: `Bearer ${KEY}` });
  const { best, quote } = partner(KEY, near.url);
  assert.equal(await best(), 'advanced');
  const before = near.asked.length;
  await quote({ originAsset: USDT, destinationAsset: ZEC, confidentiality: 'advanced' });
  assert.equal(near.asked.length, before + 1);
  Object.assign(near, { header: 'x-api-key', key: KEY });
});

test('it passes on what was asked and nothing else, and the answer as NEAR signed it', async () => {
  const { quote } = partner(KEY, near.url);
  const through = (async (_, init) => Response.json(await quote(JSON.parse(String(init!.body))))) as typeof fetch;
  const answer = await askForQuote('the desk', ask, through);
  assert.equal(answer.quoteRequest.confidentiality, 'advanced');
  assert.equal(answer.signature, sign(answer, signer));
  assert.equal(JSON.parse(signedText(answer)).referral, 'postern');
  assert.ok(!JSON.stringify(answer).includes(KEY));

  await quote({ originAsset: ZEC, destinationAsset: USDT, confidentiality: 'basic', appFees: [{ recipient: 'me.near', fee: 100 }], dry: true } as never);
  const sent = near.asked.at(-1)!;
  assert.deepEqual([sent.appFees, sent.dry], [undefined, false]);
});

test('it is of no use for anything but Postern', async () => {
  const { quote } = partner(KEY, near.url);
  const request = { originAsset: USDT, destinationAsset: ZEC, confidentiality: 'advanced' };
  const before = near.asked.length;
  for (const change of [{ confidentiality: 'public' }, { confidentiality: undefined }, { originAsset: ZEC }, { originAsset: 'nep141:wrap.near' }, { destinationAsset: USDT }]) await assert.rejects(quote({ ...request, ...change }), Refused, JSON.stringify(change));
  assert.equal(near.asked.length, before);
  for (let i = 0; i < 30; i++) await quote(request);
  await assert.rejects(quote(request), /Too many/);
});
