const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export const dollars = (n: number) => n.toLocaleString('en-US', two);
/** For limits, where cents say nothing. */
export const round = (n: number) => Math.round(n).toLocaleString('en-US');
export const zec = (usd: number, price: number) => `${(price ? usd / price : 0).toLocaleString('en-US', { maximumFractionDigits: 4 })} ZEC`;
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/** 1234.5 as ["$1,234", ".50"]. */
export function parts(n: number): [string, string] {
  const text = `$${dollars(n)}`;
  return [text.slice(0, -3), text.slice(-3)];
}

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "at 14:02", "on Monday", "on 3 Dec". */
export const since = (at: number) => `${new Date(at).toDateString() === new Date().toDateString() ? 'at' : 'on'} ${when(at)}`;

/** "14:02" today, "Monday" this week, "3 Dec" before that. */
export function when(at: number, now = Date.now()) {
  const d = new Date(at);
  const ago = now - at;
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (ago < 6 * 864e5) return days[d.getDay()];
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
