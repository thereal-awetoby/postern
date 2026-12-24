export interface Part {
  usd: number;
  at: number;
}

/** A small seeded generator, so a plan stays the same until the amount or the time changes. */
function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d);
    s = Math.imul(s ^ (s >>> 12), 0x297a2d39);
    s ^= s >>> 15;
    return (s >>> 0) / 2 ** 32;
  };
}

const HOUR = 36e5;

/**
 * Cuts an amount into round parts at uneven times. A payout that equals what came in, or that
 * is not a round number, is easy to pick out, so what is left over under $10 stays behind.
 *
 * `others` are the times of payouts already on their way to other wallets. Two payouts side by
 * side suggest one owner, so these keep at least an hour away from them.
 */
export function plan(usd: number, hours: number, others: number[] = [], now = Date.now()): Part[] {
  const whole = Math.floor(usd / 10) * 10;
  if (whole <= 0) return [];
  const want = hours === 0 ? 1 : Math.min(5, 2 + Math.floor(hours / 24));
  const unit = [1000, 500, 200, 100, 50, 20, 10].find((u) => whole / u >= want) ?? 10;
  const count = Math.min(want, Math.floor(whole / unit));

  const sums = Array.from({ length: count }, () => unit);
  let rest = whole - unit * count;
  for (let i = 0; rest >= unit; i = (i + 1) % count) {
    sums[i] += unit;
    rest -= unit;
  }
  if (rest > 0) sums.push(rest);

  const random = seeded(whole * 97 + hours);
  const gaps = [...sums, 0].map(() => 0.35 + random());
  const total = gaps.reduce((a, b) => a + b, 0);
  const taken = [...others].sort((a, b) => a - b);
  let share = 0;
  let last = now;
  return sums.map((sum, i) => {
    if (hours === 0) return { usd: sum, at: now + i * 60_000 };
    share += gaps[i] / total;
    let at = Math.max(now + share * hours * HOUR, last + HOUR / 3);
    for (const other of taken) if (Math.abs(at - other) < HOUR) at = other + HOUR * (1 + random() / 2);
    last = at;
    return { usd: sum, at };
  });
}

/** What NEAR takes for a swap out, from the swaps measured while this was built. */
export const cost = (parts: Part[]) => parts.reduce((sum, p) => sum + p.usd * 0.0035 + 0.1, 0);
