import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import { Amount } from './Amount';
import { Dock } from './Dock';
import { Door, type DoorHandle } from './Door';
import { Figure, measured } from './Figure';
import { Grains, read } from './grains';
import { Icon } from './Icon';
import { Route, Send, Wallets } from './Inside';
import { dollars, short } from './money';
import { Activity, DoorRules, GetPaid, Mark, Status } from './Outside';
import { Own, type Look } from './Own';
import { cost, plan } from './plan';
import { overLimit, payers, sample, total, type Book } from './sample';
import { inPrivate, inPublic, still, useScene, wait, type Side } from './scene';

const kept = (b: Book) => b.balance + b.wallets.reduce((sum, w) => sum + w.usd + total(w.coming), 0);

const titles: Partial<Record<Side, string>> = {
  activity: 'Activity',
  paid: 'Receive',
  door: 'The door',
  own: 'Look up an address',
  send: 'Send',
  route: 'New money goes to',
};

/** A block that fades with the state of the page. When it is off it is out of reach too. */
const Show = ({ on, children, ...rest }: { on: boolean } & ComponentProps<'div'>) => (
  <div {...rest} data-off={!on || undefined}>
    {children}
  </div>
);

export function App() {
  const [book, setBook] = useState<Book>(sample);
  const [side, setSide] = useState<Side>('intro');
  const [stranger, setStranger] = useState(false);
  const [passing, setPassing] = useState<number | null>(null);
  const [amount, setAmount] = useState('300');
  const [to, setTo] = useState('savings');
  const [hours, setHours] = useState(48);
  const [look, setLook] = useState<Look>({ at: 'start' });

  const stage = useRef<HTMLElement>(null);
  const floor = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const doorway = useRef<DoorHandle>(null);
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const typed = useRef<HTMLSpanElement>(null);
  const grains = useRef<Grains>(null);
  const pouring = useRef<ReturnType<Grains['pour']>>(null);
  const live = useRef({ book, side, stranger });
  live.current = { book, side, stranger };

  /** Back to the wallet, or to the first screen for someone who has not opened the door yet. */
  const entered = useRef(false);
  const home = useCallback(() => {
    pouring.current?.stop();
    pouring.current = null;
    setStranger(false);
    setSide(entered.current ? 'home' : 'intro');
  }, []);
  // An address you look up has no door and nothing private yet.
  const own = side === 'own';
  const { grip, flare } = useScene({ stage, door: doorway, floor, side, stranger, open: book.door.open && !own, onDown: useCallback(() => setSide('activity'), []), onHome: home });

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
    setTimeout(flare, 420);
    const whole = await grains.current.cross(out, before, next, doorway.current!.opening());
    flushSync(() => {
      setBook(after);
      setPassing(null);
    });
    inner.current?.querySelectorAll<HTMLElement>('[data-g]').forEach((s) => (s.style.visibility = ''));
    delete stage.current!.dataset.crossing;
    // Cut short, the canvas is wiped already and may be in use for something else.
    if (whole) grains.current.clear();
  }, [flare]);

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
      const early = still() ? 0 : next.at + 1500 - Date.now();
      if (early > 0 && !id) await wait(early);
      else await pass(next.id);
      await wait(30);
    }
    busy.current = false;
  }, [pass]);
  const { open, auto, perDay } = book.door;
  useEffect(() => void through(), [through, open, auto, perDay, book.payments.length]);

  /** Opens the sample's door and pays it once, so the first thing you see is a payment going through. */
  const enter = () => {
    entered.current = true;
    setBook((b) => ({ ...b, door: { ...b.door, open: true } }));
    setTimeout(() => setSide('home'), still() ? 0 : 520);
    setTimeout(() => receive(120), still() ? 0 : 1700);
  };

  // Whoever moves on does not wait for the grains: the crossing ends and the payment is through.
  useEffect(() => grains.current?.clear(), [side]);

  // To a stranger the private balance is dust.
  useEffect(() => {
    const z = inner.current;
    if (!stranger || !z) return;
    const g = grains.current!;
    g.clear();
    const gather = g.cover(read(z), z, !still());
    stage.current!.dataset.covered = '';
    return () => {
      gather().then(() => {
        delete stage.current!.dataset.covered;
        g.clear();
      });
    };
  }, [stranger]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && live.current.side !== 'intro') home();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [home]);

  const usd = Math.min(Number(amount) || 0, book.balance);
  const over = Number(amount) > book.balance;
  const others = useMemo(() => book.wallets.flatMap((w) => (w.id === to ? [] : w.coming)), [book.wallets, to]);
  const parts = useMemo(() => plan(usd, hours, others.map((p) => p.at)), [usd, hours, others]);
  const leaving = total(parts);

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
    setBook((b) => ({ ...b, wallets: [...b.wallets, { id: address, name: `Wallet ${b.wallets.length}`, address, usd: 0, holds: 'USDT', coming: [] }] }));
    return address;
  };
  /** Money meant for a wallet goes on only when the owner says so. */
  const approve = () => {
    setTo(book.route);
    setAmount(book.waiting.toFixed(2));
    setSide('send');
  };
  const sendTo = (id: string) => {
    setTo(id);
    setSide('send');
  };
  const rule = (change: Partial<Book['door']>) => setBook((b) => ({ ...b, door: { ...b.door, ...change } }));
  const route = book.wallets.find((w) => w.id === book.route);
  const title = stranger ? 'What a stranger sees' : titles[side];
  const watch = { book, passing, onPass: through };
  const close = (
    <button className="round" aria-label="Close" onClick={home}>
      <Icon name="close" />
    </button>
  );

  return (
    <main ref={stage} className="stage" data-side={side} data-stranger={stranger || undefined}>
      <div className="day" />

      <header className="bar">
        <Show on={!title || inPrivate(side)} className="bar-home">
          <svg className="tile" viewBox="0 0 42 42" aria-hidden="true">
            <Mark />
          </svg>
          {side === 'intro' || own ? (
            <strong className="name">Postern</strong>
          ) : (
            <button className="who" onClick={() => setSide('own')}>
              <small>Sample wallet</small>
              <b>
                {short(book.address)}
                <Icon name="down" />
              </b>
              <span className="sr">Look up another address</span>
            </button>
          )}
          {side !== 'intro' && !own && (
            <>
              <button className="round narrow" aria-label="Activity" onClick={() => setSide('activity')}>
                <Icon name="history" />
              </button>
              <button className="round" aria-label="See it as a stranger" onClick={() => setStranger(true)}>
                <Icon name="eye" />
                <span className="wide">See it as a stranger</span>
              </button>
            </>
          )}
        </Show>
        <Show on={!!title && !inPrivate(side)} className="bar-title">
          <h1>{title}</h1>
          {close}
        </Show>
      </header>

      <section className="public" aria-label="What anyone can see">
        <Show on={side === 'intro'} className="welcome">
          <h1>Private money for a public address</h1>
          <p>People pay the BNB address they already know. Postern moves it through shielded ZEC into wallets with no direct link back on chain.</p>
        </Show>
        <Show on={side !== 'intro' && (!own || look.at === 'read')} className="hero">
          <p className="label">{own ? 'Anyone can see' : 'Public balance'}</p>
          <Figure ref={outer} value={own && look.at === 'read' ? look.found.total : book.outside} />
          <Show on={!stranger && !own} className="under">
            <Status {...watch} onPay={() => receive(120)} />
          </Show>
        </Show>
        <Show on={stranger || side === 'activity'} className="pane activity" role="region" aria-label="Payments" tabIndex={0}>
          <Activity {...watch} stranger={stranger} />
        </Show>
        <Show on={inPublic(side) && side !== 'activity' && !stranger} className="pane">
          {side === 'paid' && <GetPaid address={book.address} />}
          {side === 'door' && <DoorRules book={book} onDoor={rule} />}
          {side === 'own' && <Own look={look} onLook={setLook} />}
        </Show>
      </section>

      <section className="night" aria-label="What only you can see">
        <div className="floor" aria-hidden="true">
          <canvas ref={floor} />
        </div>
        <Show on={side === 'intro'} className="welcome-actions">
          <button className="button gold" onClick={enter}>
            Open the door
          </button>
          <button className="button glass" onClick={() => setSide('own')}>
            <Icon name="search" />
            Look up an address
          </button>
          <p>Sample money. Nothing here is real yet.</p>
        </Show>
        <Show on={inPrivate(side)} className="night-bar">
          <h1>{titles[side]}</h1>
          {close}
        </Show>
        <Show on={side !== 'intro'} className="hero">
          {side !== 'send' && <p className="label">Private balance</p>}
          {side === 'send' ? <Amount ref={typed} value={amount} over={over} label="Amount to send, in dollars" onChange={setAmount} /> : <Figure ref={inner} value={own ? 0 : kept(book)} />}
          <Show on={!own} className="under">
            {side === 'send' ? (
              <button className="chip" onClick={() => setAmount(String(Math.floor(book.balance / 10) * 10))}>
                ${dollars(book.balance)} shielded
                <b>Max</b>
              </button>
            ) : (
              <button className="chip" disabled={stranger} aria-expanded={side === 'route'} onClick={() => setSide(side === 'route' ? 'home' : 'route')}>
                {route ? `New money goes to ${route.name}` : 'New money stays here'}
                <Icon name="down" />
              </button>
            )}
          </Show>
        </Show>
        <Show on={side !== 'intro' && !own && !stranger} className="night-body" role="region" aria-label={side === 'send' ? 'Where it goes' : 'Your wallets'} tabIndex={0}>
          {inPrivate(side) || <Wallets book={book} onApprove={approve} onSend={sendTo} />}
          {side === 'send' && <Send book={book} to={to} hours={hours} parts={parts} left={usd - leaving} others={others} onTo={setTo} onHours={setHours} onAdd={add} />}
          {side === 'route' && (
            <Route
              book={book}
              onAdd={add}
              onRoute={(id) => {
                setBook((b) => ({ ...b, route: id, waiting: id === 'stay' ? 0 : b.waiting }));
                setTimeout(home, still() ? 0 : 260);
              }}
            />
          )}
        </Show>
        <Show on={stranger} className="nobody">
          <p>
            <Icon name="hidden" />
            Nothing on this side is public.
          </p>
        </Show>
      </section>

      <div className="wall" {...grip}>
        <button className="door" disabled={stranger || side === 'intro'} onClick={() => setSide(side === 'door' ? 'home' : 'door')}>
          <span className="sr">{book.door.open ? 'The door is open.' : 'The door is shut.'} Its rules.</span>
          <Door ref={doorway} />
          <Show on={side === 'home' || side === 'route'} className="flanks">
            <span>
              <small>Door</small>
              {book.door.open ? 'Open' : 'Shut'}
            </span>
            <span>
              <small>Today</small>${book.door.used.toLocaleString('en-US')} of ${perDay.toLocaleString('en-US')}
            </span>
          </Show>
        </button>
      </div>

      <Show on={!stranger && side !== 'intro' && !own} className="dock-place">
        <Dock
          sliding={side === 'send'}
          ready={parts.length > 0 && !over}
          word={over ? 'More than is shielded' : parts.length ? `Slide to send $${leaving.toLocaleString('en-US')}` : 'Enter an amount'}
          onReceive={() => setSide(side === 'paid' ? 'home' : 'paid')}
          onSend={() => setSide('send')}
          onSlide={slide}
          onCancel={calm}
          onSent={sent}
        />
      </Show>
      <canvas ref={canvas} className="grains" aria-hidden="true" />
    </main>
  );
}
