import { known } from './roads';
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
  const answer = await known.fetch(`${DESK}/network`).then((r) => r.json());
  if (!answer.postern) throw new Error('The test desk is still starting. Try again in a minute.');
  return answer;
}
