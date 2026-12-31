import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { publish } from '../src/source.ts';

const address = (n: number) => `0x${String(n).repeat(40)}` as const;
const at = {
  network: address(1),
  postern: address(2),
  live: address(3),
  near: address(4),
  dollars: [
    { name: 'USDT', address: address(5), id: 'testnet:usdt' },
    { name: 'USDC', address: address(6), id: 'testnet:usdc' },
  ],
  since: 1,
} as const;

test('Sourcify gets the source of every contract it does not have yet', async (t) => {
  const has = new Set<string>([`/contract/97/${at.near}`]);
  const given: string[] = [];
  let status = 202;
  const sourcify = createServer(async (request, answer) => {
    const { method, url = '' } = request;
    if (method === 'GET') return void answer.writeHead(has.has(url) ? 200 : 404).end();
    let text = '';
    for await (const part of request) text += part;
    const { stdJsonInput, compilerVersion, contractIdentifier } = JSON.parse(text);
    assert.match(compilerVersion, /^0\.8\.28\+commit\.[0-9a-f]{8}$/);
    const [file, name] = contractIdentifier.split(':');
    assert.match(stdJsonInput.sources[file].content, new RegExp(`^contract ${name} `, 'm'));
    given.push(url.replace('/verify/97/', ''));
    has.add(url.replace('verify', 'contract'));
    answer.writeHead(status).end();
  }).listen(0);
  t.after(() => sourcify.close());
  const to = `http://127.0.0.1:${(sourcify.address() as AddressInfo).port}`;

  assert.equal(await publish({ ...at, dollars: [...at.dollars] }, to), 5);
  assert.deepEqual(given, [at.network, at.postern, at.live, at.dollars[0].address, at.dollars[1].address]);
  assert.equal(await publish({ ...at, dollars: [...at.dollars] }, to), 0);

  has.clear();
  status = 429;
  await assert.rejects(publish({ ...at, dollars: [...at.dollars] }, to), /Sourcify answered 429/);
});
