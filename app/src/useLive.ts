import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Address } from 'viem';
import { total, type Book, type Rules } from './book';
import { save } from './lib/kept';
import type { Live, Task } from './lib/live';
import { hasNoir } from './lib/noir';
import { DIRECT } from './lib/roads';
import type { Part } from './plan';
import type { Show, Source } from './source';

/** Through Nym an answer takes a second or two. */
const EVERY = DIRECT ? 2500 : 4000;

/** A real wallet on the test networks. The page follows the chain, and every change is signed. */
export function useLive(live: Live | null, book: Book, now: RefObject<Book>, show: Show, tell: (text: string) => void): Source {
  const [task, setTask] = useState<Task | null>(null);
  const [draft, setDraft] = useState<Rules | null>(null);
  const [paying, setPaying] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const hurry = useRef(() => {});
  const waiting = useRef(false);
  waiting.current = paying;

  useEffect(() => {
    if (!live) return;
    let on = true;
    (async () => {
      while (on) {
        const next = document.hidden ? null : await live.read(now.current).catch(() => null);
        if (on && next) await show(next);
        await new Promise<void>((done) => {
          hurry.current = done;
          setTimeout(done, waiting.current ? 800 : EVERY);
        });
      }
    })();
    return () => {
      on = false;
      hurry.current();
      setDraft(null);
      setTask(null);
    };
  }, [live, now, show]);

  useEffect(() => {
    if (live && book.address === live.owner) save(live.owner, live.keep(book));
  }, [live, book]);

  // The payment that was asked for is here, or it is not coming.
  const newest = book.payments[0]?.id;
  useEffect(() => {
    if (!paying) return;
    const late = setTimeout(() => setPaying(false), 20_000);
    return () => {
      clearTimeout(late);
      setPaying(false);
    };
  }, [paying, newest]);

  const act = useCallback(
    async <T,>(job: (live: Live) => Promise<T>) => {
      try {
        const result = await job(live!);
        hurry.current();
        return { result };
      } catch (error) {
        tell(error instanceof Error ? error.message : 'That did not work.');
        return null;
      } finally {
        setTask(null);
      }
    },
    [live, tell],
  );

  const rules = draft ?? book.door;
  const rule = (change: Partial<Rules>) => setDraft({ ...rules, ...change });
  const sign = async () => {
    const done = await act((l) => l.open(rules, setTask));
    if (done) setDraft(null);
    return !!done;
  };

  /** Sends one part now. Noir asks the owner. */
  const pay = async (id: string, part: Part) => {
    const wallet = now.current.wallets.find((w) => w.id === id)!;
    setAsking(part.id!);
    const sent = await act((l) => l.payOut(wallet, part, now.current));
    setAsking(null);
    if (!sent) return;
    const { left, refund } = sent.result;
    show((b) => ({ ...b, wallets: b.wallets.map((w) => (w.id === id ? { ...w, refund, coming: w.coming.map((p) => (p.id === part.id ? { ...p, left } : p)) } : w)) }));
  };

  return {
    name: live?.name ?? '',
    icon: live?.icon,
    payment: 15,
    paying,
    rules,
    asking,
    signing: { task, changed: draft !== null, sign, noir: hasNoir() ? () => act((l) => l.useNoir(now.current)).then((found) => found && rule({ to: found.result })) : undefined },
    pay: async () => {
      setPaying(true);
      if (!(await act((l) => l.pay()))) setPaying(false);
    },
    pass: (id) => {
      const payment = book.payments.find((p) => p.id === id);
      if (payment) void act((l) => l.pass(payment, book.door));
    },
    rule: (change) => {
      if (change.open === false) void act((l) => l.close(setTask));
      else if (change.open) void sign();
      else rule(change);
    },
    meet: async (address) => {
      const used = await live?.usedBefore(address as Address).catch(() => undefined);
      if (used !== undefined) void show((b) => ({ ...b, wallets: b.wallets.map((w) => (w.address === address ? { ...w, used } : w)) }));
    },
    send: async (id, parts) => {
      const planned = parts.map((p) => ({ ...p, id: crypto.randomUUID() }));
      await show((b) => ({ ...b, balance: b.balance - total(planned), wallets: b.wallets.map((w) => (w.id === id ? { ...w, coming: [...w.coming, ...planned] } : w)) }));
      const first = planned.find((p) => p.at <= Date.now());
      if (first) await pay(id, first);
    },
    sendPart: pay,
    prove: (claim, by) => act((l) => l.prove(claim, by)).then((done) => done?.result ?? null),
    dropPart: (id, part) => {
      show((b) => ({ ...b, balance: b.balance + part.usd, wallets: b.wallets.map((w) => (w.id === id ? { ...w, coming: w.coming.filter((p) => p.id !== part.id) } : w)) }));
    },
  };
}
