import { ZEC } from '../../app/src/lib/near.ts';

let price = 700;
let asked = 0;

/** ZEC in dollars as NEAR prices it, asked for at most once a minute. */
export async function zecPrice() {
  if (Date.now() - asked > 60_000) {
    asked = Date.now();
    const tokens = await fetch('https://1click.chaindefuser.com/v0/tokens', { signal: AbortSignal.timeout(5_000) })
      .then((r) => r.json() as Promise<{ assetId: string; price: number }[]>)
      .catch(() => []);
    price = tokens.find((t) => t.assetId === ZEC)?.price ?? price;
  }
  return price;
}
