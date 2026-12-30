import written from '../network.json';
import { known } from './roads';
import type { Deployment } from './testnet.ts';

/** The desk stands in for NEAR on the test networks. A build can name another one than ours. */
export const DESK: string = import.meta.env.VITE_DESK || written.desk;

let found: Promise<Deployment> | undefined;

/** Where the contracts are. The desk put them there, so it is asked if that is not written down. */
export const contracts = () =>
  (found ??= find().catch((error) => {
    found = undefined;
    throw error;
  }));

async function find(): Promise<Deployment> {
  if (written.contracts && DESK === written.desk) return written.contracts;
  const answer = await known.fetch(`${DESK}/network`).then((r) => r.json());
  if (!answer.postern) throw new Error('The test desk is still starting. Try again in a minute.');
  return answer;
}
