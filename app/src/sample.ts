import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { overLimit, total, type Book, type Payment } from './book';
import { cost } from './plan';
import { still, wait } from './scene';
import type { Show, Source } from './source';

const day = 864e5;
const now = Date.now();

/** Made-up money, for looking around without a wallet. */
export const sample: Book = {
  address: '0x52908400098527886E0F7030069857D2E4169EE7',
  outside: 0,
  balance: 1860.5,
  arriving: 0,
  payments: [
    { id: '3', usd: 1450, token: 'USDT', from: '0x91C2A7F04e5B6D3C8f9017ab2C44d8E6750103aF', at: now - 2.2 * day, gone: now - 2.19 * day },
    { id: '2', usd: 318.4, token: 'USDC', from: '0x3Be07d51c9A2F86407cE1d9B5A60F2D47C81e09D', at: now - 5.1 * day, gone: now - 5.09 * day },
    { id: '1', usd: 60, token: 'USDT', from: '0xA40f9B7718DE25c06A3B8F1E4c9D27056fb8c132', at: now - 9.4 * day, gone: now - 9.39 * day },
  ],
  wallets: [
    { id: 'savings', name: 'Savings', address: '0x9C04E17Ba62d5F3308CD91e47aB0f86C25D341Fa', usd: 1200, holds: 'USDT', coming: [], came: [] },
    { id: 'rent', name: 'Rent', address: '0x1F77bc4e09A8d25376f1c0e94d6b3a8157C9e210', usd: 300, holds: 'USDC', coming: [], came: [] },
    { id: 'exchange', name: 'Exchange', address: '0x7AD3508EC61F94b27D0A5cE83b19f246D07c58B6', usd: 0, holds: 'USDT', coming: [], came: [], linked: 'Your old address has paid this one. Sending here ties the two together.' },
  ],
  route: 'stay',
  waiting: 0,
  zec: 695,
  used: 0,
  doors: [],
  door: { open: false, perDay: 2000, cost: 3, auto: true, to: 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0' },
};

const payers = ['0x91C2A7F04e5B6D3C8f9017ab2C44d8E6750103aF', '0xE58D16BA90C7f2430dE4b8a17F5c639d02EB74C1', '0x3Be07d51c9A2F86407cE1d9B5A60F2D47C81e09D'];

/** A payment has gone through, and what is left of it after the swap is private. */
const through =
  (p: Payment) =>
  (b: Book): Book => {
    const arrives = Math.round(p.usd * 0.995 * 100) / 100;
    return {
      ...b,
      outside: Math.max(0, b.outside - p.usd),
      balance: b.balance + arrives,
      waiting: b.waiting + (b.route === 'stay' ? 0 : arrives),
      used: b.used + p.usd,
      payments: b.payments.map((x) => (x.id === p.id ? { ...x, gone: Date.now() } : x)),
    };
  };

/** The tour. The door works the way the real one does, on money that is not there. */
export function useSample(on: boolean, book: Book, now: RefObject<Book>, show: Show): Source {
  const pay = useCallback(
    (usd = 120) => {
      const at = Date.now();
      show((b) => ({ ...b, outside: b.outside + usd, payments: [{ id: String(at), usd, token: 'USDT', from: payers[b.payments.length % payers.length], at }, ...b.payments] }));
    },
    [show],
  );

  // One payment at a time goes through, oldest first, while the door is open and set to work by itself.
  const busy = useRef(false);
  const pass = useCallback(
    async (id?: string) => {
      if (busy.current) return;
      busy.current = true;
      for (;;) {
        const b = now.current;
        const next = id ? b.payments.find((p) => p.id === id && !p.gone) : b.door.auto && b.payments.findLast((p) => !p.gone && !overLimit(b, p));
        if (!next || !b.door.open) break;
        const early = still() ? 0 : next.at + 1500 - Date.now();
        if (early > 0 && !id) await wait(early);
        else await show(through(next), next.id);
        await wait(30);
      }
      busy.current = false;
    },
    [now, show],
  );
  const { open, auto, perDay } = book.door;
  useEffect(() => void (on && pass()), [on, pass, open, auto, perDay, book.payments.length]);

  return {
    name: 'Sample wallet',
    payment: 120,
    rules: book.door,
    pay: () => pay(),
    pass,
    rule: (change) => show((b) => ({ ...b, door: { ...b.door, ...change } })),
    send: (id, parts) => {
      const leaving = total(parts) + cost(parts);
      show((b) => ({
        ...b,
        balance: b.balance - leaving,
        waiting: id === b.route ? Math.max(0, b.waiting - leaving) : b.waiting,
        wallets: b.wallets.map((w) => (w.id === id ? { ...w, coming: [...w.coming, ...parts] } : w)),
      }));
    },
  };
}
