import pinned from '../network.json';

/** The desk stands in for NEAR on the test networks. A build can name another one than ours. */
export const DESK: string = import.meta.env.VITE_DESK || pinned.desk;

/** The contract that deployed all the others. Empty until it is known. */
let at = DESK === pinned.desk ? pinned.testNetwork : '';
export const testNetwork = () => at;

/** Asks the desk where the contracts are, if that is not written down. It also wakes up a desk that is asleep. */
export async function findTestNetwork() {
  if (!DESK) return '';
  const answer = await fetch(`${DESK}/network`).then((r) => r.json(), () => ({}));
  return (at ||= answer.testNetwork ?? '');
}
