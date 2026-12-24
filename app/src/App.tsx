import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { Amount } from './Amount';
import { Door, Light } from './Door';
import { Exit } from './Exit';
import { Figure, measured } from './Figure';
import { Grains, read } from './grains';
import { Inside } from './Inside';
import { dollars } from './money';
import { still, useWall, wait, type Side } from './motion';
import { Outside } from './Outside';
import { Own, type Look } from './Own';
import { cost, plan } from './plan';
import { overLimit, payers, sample, total, type Book } from './sample';

const kept = (b: Book) => b.balance + b.wallets.reduce((sum, w) => sum + w.usd + total(w.coming), 0);

export function App() {
  const [book, setBook] = useState<Book>(sample);
  const [side, setSide] = useState<Side>('home');
  const [stranger, setStranger] = useState(false);
  const [passing, setPassing] = useState<number | null>(null);
  const [limit, setLimit] = useState(String(sample.door.perDay));
  const [amount, setAmount] = useState('300');
  const [to, setTo] = useState('savings');
  const [hours, setHours] = useState(48);
  const [look, setLook] = useState<Look>({ at: 'start' });

  const stage = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const doorway = useRef<SVGSVGElement>(null);
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const typed = useRef<HTMLSpanElement>(null);
  const grains = useRef<Grains>(null);
  const pouring = useRef<ReturnType<Grains['pour']>>(null);
  const live = useRef({ book, side, stranger });
  live.current = { book, side, stranger };
  const wall = useWall(stage, side, stranger);

  useEffect(() => {
    const g = new Grains(canvas.current!);
    grains.current = g;
    const fit = () => g.fit();
    addEventListener('resize', fit);
    return () => {
      g.clear();
      removeEventListener('resize', fit);
    };
  }, []);

  /** Takes a payment through the door. The amount leaves one side and the total changes on the other. */
  const pass = useCallback(async (id: number) => {
    const { book: b } = live.current;
    const p = b.payments.find((x) => x.id === id);
    if (!p || p.gone) return;
    setPassing(id);
    const arrives = Math.round(p.usd * 0.995 * 100) / 100;
    const after = (x: Book): Book => ({
      ...x,
      outside: Math.max(0, x.outside - p.usd),
      balance: x.balance + arrives,
      waiting: x.waiting + (x.route === 'stay' ? 0 : arrives),
      payments: x.payments.map((x) => (x.id === id ? { ...x, gone: Date.now() } : x)),
      door: { ...x.door, used: x.door.used + p.usd },
    });
    const { side, stranger } = live.current;
    const a = outer.current;
    const z = inner.current;
    if (side !== 'home' || stranger || still() || document.hidden || !a || !z || !grains.current) {
      await wait(400);
      setBook(after);
      setPassing(null);
      return;
    }
    await document.fonts.load('500 60px "Overused Grotesk"');
    const before = read(z);
    const next = measured(z, kept(after(b)), read);
    const out = read(a);
    const spans = [...z.querySelectorAll<HTMLElement>('[data-g]')];
    spans.forEach((s, i) => {
      if (!next.some((n) => n.char === before[i].char && n.size === before[i].size && Math.abs(n.x - before[i].x) < 0.5)) s.style.visibility = 'hidden';
    });
    stage.current!.dataset.crossing = '';
    await grains.current.cross(out, before, next, doorway.current!.getBoundingClientRect());
    flushSync(() => {
      setBook(after);
      setPassing(null);
    });
    inner.current?.querySelectorAll<HTMLElement>('[data-g]').forEach((s) => (s.style.visibility = ''));
    delete stage.current!.dataset.crossing;
    grains.current.clear();
  }, []);

  const receive = useCallback((usd: number) => {
    const at = Date.now();
    setBook((b) => ({
      ...b,
      outside: b.outside + usd,
      payments: [{ id: at, usd, token: 'USDT', from: payers[b.payments.length % payers.length], at }, ...b.payments],
    }));
  }, []);

  // One payment at a time goes through, oldest first, while the door is open and set to work by itself.
  const busy = useRef(false);
  const through = useCallback(async (id?: number) => {
    if (busy.current) return;
    busy.current = true;
    for (;;) {
      const { book: b } = live.current;
      const next = id
        ? b.payments.find((p) => p.id === id && !p.gone)
        : b.door.auto && b.payments.findLast((p) => !p.gone && !overLimit(b, p));
      if (!next || !b.door.open) break;
      const early = next.at + 1500 - Date.now();
      if (early > 0 && !id) await wait(early);
      else await pass(next.id);
      await wait(30);
    }
    busy.current = false;
  }, [pass]);
  const { open, auto, perDay } = book.door;
  useEffect(() => void through(), [through, open, auto, perDay, book.payments.length]);

  // The sample opens its door and is paid once, so the first thing you see is a payment going through.
  useEffect(() => {
    const open = setTimeout(() => setBook((b) => ({ ...b, door: { ...b.door, open: true } })), 450);
    const paid = setTimeout(() => receive(120), 1700);
    return () => {
      clearTimeout(open);
      clearTimeout(paid);
    };
  }, [receive]);

  // Whoever moves on does not wait for the grains: the crossing ends and the payment is through.
  useEffect(() => grains.current?.clear(), [side, stranger]);

  const home = useCallback(() => {
    pouring.current?.stop();
    pouring.current = null;
    setSide('home');
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') home();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [home]);

  const usd = Math.min(Number(amount) || 0, book.balance);
  const others = useMemo(() => book.wallets.flatMap((w) => (w.id === to ? [] : w.coming.map((p) => p.at))), [book.wallets, to]);
  const parts = useMemo(() => plan(usd, hours, others), [usd, hours, others]);
  const leaving = parts.reduce((sum, p) => sum + p.usd, 0);

  const slide = (p: number, exit: DOMRect) => {
    if (still() || !typed.current || !grains.current) return;
    if (p > 0 && !pouring.current) {
      pouring.current = grains.current.pour(read(typed.current), exit);
      stage.current!.dataset.pouring = '';
    }
    pouring.current?.at(p);
  };
  const calm = () => {
    pouring.current?.stop();
    pouring.current = null;
    delete stage.current!.dataset.pouring;
  };
  const sent = () => {
    calm();
    const coming = parts.map((p) => ({ usd: p.usd - cost([p]), at: p.at }));
    setBook((b) => ({
      ...b,
      balance: b.balance - leaving,
      waiting: to === b.route ? Math.max(0, b.waiting - leaving) : b.waiting,
      wallets: b.wallets.map((w) => (w.id === to ? { ...w, coming: [...w.coming, ...coming] } : w)),
    }));
    setSide('home');
  };

  const add = (address: string) => {
    const known = book.wallets.find((w) => w.address.toLowerCase() === address.toLowerCase());
    if (known) return known.id;
    setBook((b) => ({ ...b, wallets: [...b.wallets, { id: address, name: `Wallet ${b.wallets.length}`, address, usd: 0, coming: [] }] }));
    return address;
  };
  /** Money meant for a wallet goes on only when the owner says so. */
  const approve = () => {
    setTo(book.route);
    setAmount(book.waiting.toFixed(2));
    setSide('send');
  };
  const door = (change: Partial<Book['door']>) => setBook((b) => ({ ...b, door: { ...b.door, ...change } }));
  const route = book.wallets.find((w) => w.id === book.route);
  const working = side === 'send' || side === 'route';

  return (
    <main
      ref={stage}
      className="stage"
      data-side={side}
      data-stranger={stranger || undefined}
      style={{ '--open': book.door.open && side !== 'own' ? 1 : 0 } as CSSProperties}
    >
      <header className="top">
        <a className="mark" href="./">
          <svg viewBox="0 0 16 22" aria-hidden="true">
            <path d="M0 22V8a8 8 0 0 1 16 0v14z" />
          </svg>
          Postern
          {side !== 'own' && (
            <i>
              sample<span className="extra"> money</span>
            </i>
          )}
        </a>
        {side === 'home' ? (
          <span className="choice" role="group" aria-label="See this page as">
            <button aria-pressed={!stranger} onClick={() => setStranger(false)}>
              You
            </button>
            <button aria-pressed={stranger} onClick={() => setStranger(true)}>
              Stranger
            </button>
          </span>
        ) : (
          <button className="text" onClick={home}>
            {working ? 'Cancel' : 'Done'}
          </button>
        )}
      </header>

      <section className="outside" aria-label="What anyone can see">
        {side === 'own' ? (
          <Own look={look} onLook={setLook} />
        ) : (
          <Outside book={book} side={side} stranger={stranger} passing={passing} go={setSide} onPay={() => receive(120)} onPass={through} onDoor={door} />
        )}
      </section>

      <section className="inside" aria-label="What only you can see">
        <Light />
        <div className="inside-head">
          <div className="inside-figure">
            {side === 'send' ? (
              <Amount ref={typed} value={amount} label="Amount to send, in dollars" onChange={setAmount} />
            ) : (
              <Figure ref={inner} value={kept(book)} />
            )}
          </div>
          <p className="label">
            {side === 'send' ? (
              <>
                <span>of ${dollars(book.balance)}</span>
                <button className="text small-only" onClick={home}>
                  Cancel
                </button>
              </>
            ) : side === 'route' ? (
              <>
                <span>Only you can see</span>
                <button className="text small-only" onClick={home}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <span>Only you can see</span>
                <span>
                  <span className="extra">New money </span>
                  <button className="text" onClick={() => setSide('route')}>
                    {route ? `goes to ${route.name}` : 'stays here'}
                  </button>
                </span>
              </>
            )}
          </p>
        </div>
        <div className="inside-body" role="region" aria-label={side === 'send' ? 'Where it goes' : 'Your wallets'} tabIndex={0}>
          <Inside
            book={book}
            side={side}
            to={to}
            hours={hours}
            parts={parts}
            left={usd - leaving}
            others={others}
            onTo={setTo}
            onHours={setHours}
            onAdd={add}
            onApprove={approve}
            onRoute={(id) => {
              setBook((b) => ({ ...b, route: id, waiting: id === 'stay' ? 0 : b.waiting }));
              setTimeout(home, still() ? 0 : 220);
            }}
          />
        </div>
        <p className="nobody" aria-hidden={!stranger && side !== 'own'}>
          {stranger ? 'A stranger sees nothing on this side.' : 'This side would be yours. Nobody else could read it.'}
        </p>
      </section>

      <div className="wall">
        <div className="grip" role="separator" aria-orientation="horizontal" aria-label="Move the wall" tabIndex={side === 'home' && !stranger ? 0 : -1} {...wall} />
        <div className="outside-figure">
          <p className="label">
            <span>{side === 'door' ? 'Most that can leave in a day' : 'Anyone can see'}</span>
          </p>
          {side === 'door' ? (
            <Amount
              value={limit}
              label="Most that can leave in a day, in dollars"
              onChange={(v) => {
                setLimit(v);
                door({ perDay: Number(v) || 0 });
              }}
            />
          ) : (
            <Figure ref={outer} value={side === 'own' ? (look.at === 'read' ? look.found.total : 0) : book.outside} />
          )}
        </div>
        <Door ref={doorway} open={book.door.open && side !== 'own'} perDay={book.door.perDay} fixed={side === 'own' || stranger} onClick={() => setSide(side === 'door' ? 'home' : 'door')} />
      </div>

      <Exit
        sliding={side === 'send'}
        ready={parts.length > 0}
        label={`Send $${dollars(leaving)}`}
        onOpen={() => setSide('send')}
        onSlide={slide}
        onCancel={calm}
        onSent={sent}
      />
      <canvas ref={canvas} className="grains" aria-hidden="true" />
    </main>
  );
}
