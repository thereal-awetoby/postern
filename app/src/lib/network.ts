import { OTHER_NODES, TEST_NODES } from './hosts.ts';
import { apart, known } from './roads';
import type { Deployment } from './testnet.ts';

/**
 * The desk stands in for NEAR on the test networks. It is at the address of the site itself, unless
 * VITE_DESK names another one. Without one the app is a tour.
 */
const where: string = import.meta.env.VITE_DESK ?? (import.meta.env.DEV ? '' : '.');
export const DESK = where && new URL(where, location.href).href.replace(/\/$/, '');

let found: Promise<Deployment> | undefined;

/** Where the contracts are. The desk put them there, so it is asked. */
export const contracts = () =>
  (found ??= find().catch((error) => {
    found = undefined;
    throw error;
  }));

async function find(): Promise<Deployment> {
  // The desk that sends this site writes it into one of the files. That takes no question, so it says nothing about you.
  const own = new URL(DESK).origin === location.origin;
  const written = own && (await import(/* @vite-ignore */ `${DESK}/network.js`).catch(() => null));
  const answer = written?.default ?? (await known.fetch(`${DESK}/network`).then((r) => r.json()));
  if (!answer.postern) throw new Error('The test desk is still starting. Try again in a minute.');
  return answer;
}

/**
 * Gets ready while the visitor still reads the page. Each road greets a node of its own, and not the
 * desk, which would hear from both. What the page loads from the desk it loads now as well. Later the
 * time would tell when a wallet connects.
 */
export function prepare() {
  [known.node, apart.node] = [TEST_NODES[0], OTHER_NODES[0]];
  void contracts().catch(() => {});
}
