import { ECHOES, LIVE_NODES, NEAR, NYM, OTHER_NODES, RESOLVERS, TEST_NODES, TRACE } from './hosts.ts';
import { DESK } from './network';
import { apart, known } from './roads';
import { PHONE } from './tunnel.ts';

const host = (url: string) => new URL(url).host;
const hosts = (urls: string[]) => urls.map(host).join(', ');
const desk = DESK ? host(DESK) : 'the test desk';
const ours =
  desk === location.host
    ? 'Your questions reach it from where you leave Nym. But this page comes from the same server, so it could compare the times. The live network has no desk.'
    : 'All it sees of you is where you leave Nym.';

export interface Flow {
  what: string;
  to: string;
  /** through Nym by the first route, the second or both, or not through Nym */
  way: 'Route 1' | 'Route 2' | 'Both routes' | 'Direct';
  /** why it cannot go through Nym */
  why?: string;
}

/** Every request of the site, and where it goes. */
export const flows: Flow[] = [
  { what: 'Door, balance and history of the known address', to: hosts(TEST_NODES), way: 'Route 1' },
  { what: 'Quotes, test money and progress on the way in', to: desk, way: 'Route 1' },
  { what: 'A live quote from NEAR, for the contract to check', to: DESK ? `${desk}, which has a key for NEAR, or ${host(NEAR)}` : host(NEAR), way: 'Route 1' },
  { what: 'Looking up an address', to: hosts(LIVE_NODES), way: 'Route 1' },
  { what: 'Balances of the other wallets, and the signature under a quote for the way back', to: hosts(OTHER_NODES), way: 'Route 2' },
  { what: 'Quotes and progress on the way back', to: desk, way: 'Route 2' },
  { what: 'The payments in a proof someone sent you', to: hosts(TEST_NODES), way: 'Route 1' },
  { what: 'The payouts in that proof, and the signatures under their quotes', to: hosts(OTHER_NODES), way: 'Route 2' },
  { what: 'A first hello to the node, the same for everyone', to: host(TEST_NODES[0]), way: 'Route 1' },
  { what: 'The same hello for the other wallets', to: host(OTHER_NODES[0]), way: 'Route 2' },
  { what: 'Which IP address the others see', to: hosts([TRACE, ...ECHOES]), way: 'Both routes' },
  { what: 'The names of all these services', to: hosts(RESOLVERS), way: 'Both routes' },
  { what: 'The list of Nym nodes', to: host(NYM), way: 'Direct', why: 'Nym needs it before it can carry anything.' },
  { what: 'The packets for Nym', to: 'one gateway per route, over wss', way: 'Direct', why: 'This is the way into Nym. The gateway sees you, but not what you ask, or whom.' },
  { what: 'The files of this site, one of which has the addresses of the contracts', to: location.host, way: 'Direct', why: 'They are what starts Nym.' },
  { what: 'Requests of the test desk itself', to: 'both test networks, and NEAR', way: 'Direct', why: `It is a server that stands in for NEAR. ${ours}` },
  { what: 'Requests your wallet makes', to: 'servers of its own', way: 'Direct', why: 'A page cannot reach into a wallet. The wallet sends what you sign.' },
  { what: 'Links to a block explorer', to: 'testnet.bscscan.com, testnet.zcashexplorer.app', way: 'Direct', why: 'They open in a tab of their own, and only when you tap one.' },
  { what: 'The other half of this test', to: 'the services in it', way: 'Direct', why: 'There has to be something to compare with. Only this page does that.' },
];

export interface Report {
  at: string;
  /** milliseconds until each route was open */
  setup: [number, number];
  /** the service that was asked, and the IP address it saw on route 1, on route 2 and without Nym */
  echo: string;
  seen: [string, string, string];
  /** whether both routes end at an exit gateway in Nym's own list, or null if that could not be read */
  exits: boolean | null;
  /** what happened to requests that tried to go around Nym */
  around: { how: string; to: string[]; stopped: boolean }[];
  times: { what: string; way: string; first: number; later: number; direct: number | null }[];
}

export const different = ({ seen }: Pick<Report, 'seen'>) => new Set(seen).size === 3 && !seen.includes('');
export const allStopped = ({ around }: Pick<Report, 'around'>) => around.every((a) => a.stopped);

const direct: typeof fetch = (input, init) => fetch(input, { signal: AbortSignal.timeout(20_000), ...init });

/** Runs the test, and hands over each part when it is there. */
export async function run(tell: (part: Partial<Report>) => void) {
  tell({ at: new Date().toISOString() });
  await known.open();
  await apart.open();
  tell({ setup: [known.took, apart.took] });
  const [{ echo, seen }, exits] = await Promise.all([whoTheySee(), listOfExits()]);
  tell({ echo, seen, exits: exits && exits.has(seen[0]) && exits.has(seen[1]) });
  tell({ around: await goAround() });
  const times: Report['times'] = [];
  for (const job of jobs) {
    times.push(await time(job));
    tell({ times: [...times] });
  }
}

/** Asks one echo service all three ways, or the next one if it does not answer through Nym. */
async function whoTheySee(): Promise<Pick<Report, 'echo' | 'seen'>> {
  const said = (get: typeof fetch, url: string) =>
    get(url)
      .then((r) => r.text())
      .then((text) => (/^[\da-f.:]{7,45}$/i.test(text.trim()) ? text.trim() : ''))
      .catch(() => '');
  for (const url of ECHOES) {
    const seen = (await Promise.all([known.fetch, apart.fetch, direct].map((get) => said(get, url)))) as Report['seen'];
    if ((seen[0] && seen[1]) || url === ECHOES.at(-1)) return { echo: host(url), seen };
  }
  throw new Error('There is no echo service.');
}

async function listOfExits() {
  interface Node {
    description: { declared_role: { exit_ipr: boolean }; host_information: { ip_address: string[] } };
  }
  try {
    const { data } = (await (await direct(`${NYM}/api/v2/nym-nodes/described`)).json()) as { data: Node[] };
    return new Set(data.filter((n) => n.description.declared_role.exit_ipr).flatMap((n) => n.description.host_information.ip_address));
  } catch {
    return null;
  }
}

/** Loads the real site in a hidden frame, and tries to reach every service from there without Nym. */
async function goAround() {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = 'app.html';
  document.body.append(frame);
  await new Promise((done) => (frame.onload = done));
  const site = frame.contentWindow as Window & typeof globalThis;
  const refused = new Set<string>();
  site.document.addEventListener('securitypolicyviolation', (e) => refused.add(`${e.effectiveDirective} ${e.blockedURI.split('/')[2]}`));

  const [node] = TEST_NODES;
  const xhr = (url: string) => {
    const request = new site.XMLHttpRequest();
    request.open('GET', url);
    request.send();
  };
  const ways: { how: string; to: string[]; rule?: string; go: (url: string) => unknown }[] = [
    { how: 'fetch', to: [...TEST_NODES, ...OTHER_NODES, ...LIVE_NODES, NEAR, DESK, ...ECHOES].filter(Boolean), go: (url) => site.fetch(url) },
    { how: 'XMLHttpRequest', to: [node], go: xhr },
    { how: 'WebSocket', to: [node.replace('https', 'wss')], go: (url) => new site.WebSocket(url) },
    { how: 'EventSource', to: [node], go: (url) => new site.EventSource(url) },
    { how: 'sendBeacon', to: [node], go: (url) => site.navigator.sendBeacon(url) },
    { how: 'an image', to: [node], rule: 'img-src', go: (url) => (new site.Image().src = url) },
  ];
  const around: Report['around'] = [];
  for (const { how, to, rule = 'connect-src', go } of ways) {
    refused.clear();
    for (const url of to) {
      // Some of them complain at once and some later. What counts is what the browser says it refused.
      await (async () => go(url))().catch(() => {});
      await new Promise((done) => setTimeout(done, 100));
    }
    around.push({ how, to: to.map(host), stopped: to.every((url) => refused.has(`${rule} ${host(url)}`)) });
  }
  frame.remove();
  return around;
}

interface Job {
  what: string;
  way: string;
  road: typeof known;
  url: string;
  init?: RequestInit;
}

const block: RequestInit = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) };
export const jobs: Job[] = [
  { what: `Latest block, ${host(TEST_NODES[0])}`, way: 'Route 1', road: known, url: TEST_NODES[0], init: block },
  { what: `Latest block, ${host(OTHER_NODES[0])}`, way: 'Route 2', road: apart, url: OTHER_NODES[0], init: block },
  { what: `NEAR’s prices, ${host(NEAR)}`, way: 'Route 1', road: known, url: `${NEAR}/v0/tokens` },
  ...(DESK ? [{ what: `Prices at the test desk, ${host(DESK)}`, way: 'Route 2', road: apart, url: `${DESK}/v0/tokens` }] : []),
];

const median = (all: number[]) => all.toSorted((a, b) => a - b)[all.length >> 1];

/** The first request has to look the host up and shake hands with it. The later ones do not. */
async function time({ what, way, road, url, init }: Job) {
  const once = async (get: typeof fetch) => {
    const start = performance.now();
    await (await get(url, init)).arrayBuffer();
    return performance.now() - start;
  };
  const four = async (get: typeof fetch) => [await once(get), await once(get), await once(get), await once(get)];
  const [first, ...later] = await four(road.fetch).catch(() => [NaN, NaN, NaN, NaN]);
  // Some services do not answer a page that asks directly.
  const without = await four(direct).then(([, ...rest]) => median(rest), () => null);
  return { what, way, first, later: median(later), direct: without };
}

const ms = (n: number | null) => (n === null ? 'does not answer pages' : Number.isNaN(n) ? 'no answer' : `${Math.round(n)}`);
const table = (head: string[], rows: string[][]) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

/** The report as Markdown. The visitor's own IP address is left out. */
export const asText = (r: Report) => `# Routing report: Postern

${r.at}, ${navigator.userAgent}

Both routes are Nym clients of their own, each in a hidden frame. Route 1 opened after ${Math.round(r.setup[0])} ms, route 2 after ${Math.round(r.setup[1])} ms.${PHONE ? ' On a phone they do not send all the time, to spare its data.' : ''}

## 1. Outbound flows

${table(['Flow', 'Goes to', 'Way', 'Why not through Nym'], flows.map((f) => [f.what, f.to, f.way === 'Direct' ? 'clearnet' : `mixnet, ${f.way.toLowerCase()}`, f.why ?? '']))}

## 2. Source address, as ${r.echo} sees it

${table(['Path', 'Address'], [['Route 1', r.seen[0] || 'no answer'], ['Route 2', r.seen[1] || 'no answer'], ['Without Nym', r.seen[2] ? 'left out, it is the visitor’s own' : 'no answer']])}

Result: ${different(r) ? 'PASS, all three are different' : 'FAIL'}
${r.exits === null ? 'Nym’s list of nodes could not be read.' : r.exits ? 'Both routes end at an exit gateway in Nym’s own list.' : 'Not both addresses are in Nym’s own list of exit gateways.'}

## 3. Going around Nym

The real page was loaded in a frame, and every service was asked from there without Nym. Its Content Security Policy has no \`connect-src\`, so the browser refuses any connection.

${table(['Attempt', 'To', 'Result'], r.around.map((a) => [a.how, a.to.join(', '), a.stopped ? 'blocked by the browser' : 'WENT THROUGH']))}

Result: ${allStopped(r) ? 'PASS, nothing left the page' : 'FAIL'}
Limits: the policy covers requests, sockets, beacons, frames and images of the page. It does not cover WebRTC, which this site does not use, or the wallet, explorer links and the loading of the page itself, which are listed in part 1.

## 4. Latency in milliseconds, median of 3 after the first

${table(['Request', 'Way', 'First through Nym', 'Later through Nym', 'Direct'], r.times.map((t) => [t.what, t.way.toLowerCase(), ms(t.first), ms(t.later), ms(t.direct)]))}
`;
