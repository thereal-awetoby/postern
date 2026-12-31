import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Amount } from './Amount';
import { empty, kept, settled, total, type Book } from './book';
import type { Reuse } from './check';
import { Connect } from './Connect';
import { useGrains } from './crossing';
import { Dock } from './Dock';
import { Door, type DoorHandle } from './Door';
import { DoorRules } from './DoorRules';
import { Figure } from './Figure';
import { Icon } from './Icon';
import { Route, Send, Wallets } from './Inside';
import { inFront, load } from './lib/kept';
import type { Live } from './lib/live';
import { DESK } from './lib/network';
import { apart, DIRECT, known } from './lib/roads';
import { findWallets, PICKED, type Found } from './lib/wallets';
import { dollars, round, short } from './money';
import { Activity, GetPaid, Mark, Status } from './Outside';
import { Own, type Look } from './Own';
import { Prove } from './Prove';
import { cost, most, plan } from './plan';
import { sample, useSample } from './sample';
import { inPrivate, inPublic, still, useScene, wait, type Side } from './scene';
import type { Show } from './source';
import { useLive } from './useLive';
import { useWay } from './Way';

const titles: Partial<Record<Side, string>> = {
  activity: 'Activity',
  paid: 'Receive',
  door: 'The door',
  own: 'Look up an address',
  send: 'Send',
  route: 'New money goes to',
  prove: 'Prove where it came from',
  connect: 'Connect a wallet',
};

/** The wallet used last time, so coming back needs no questions. */
const LAST = 'postern wallet';
const last = {
  get: () => {
    try {
      return localStorage.getItem(LAST);
    } catch {
      return null;
    }
  },
  set: (id: string | null) => {
    try {
      if (id) localStorage.setItem(LAST, id);
      else localStorage.removeItem(LAST);
    } catch {
      // Private windows may refuse. Then the page asks again next time.
    }
  },
};

/** A phone sent this page to the wallet that was picked in its list. */
const picked = !!DESK && location.search === PICKED && !last.get();
/** The routing report loads this page in a frame. There it asks nothing by itself. */
const early = !!DESK && parent === window;
/** The landing page has a link to the look-up. */
const start: Side = picked ? 'connect' : location.search === '?look' ? 'own' : 'intro';
if (location.search) history.replaceState(null, '', location.pathname);

/** A block that fades with the state of the page. When it is off it is out of reach too. */
const Fade = ({ on, children, ...rest }: { on: boolean } & ComponentProps<'div'>) => (
  <div {...rest} data-off={!on || undefined}>
    {children}
  </div>
);

export function App() {
  const [book, setBook] = useState<Book>(sample);
  const [live, setLive] = useState<Live | null>(null);
  const [side, setSide] = useState<Side>(start);
  const [stranger, setStranger] = useState(false);
  const [passing, setPassing] = useState<string | null>(null);
  const [amount, setAmount] = useState('300');
  const [to, setTo] = useState('savings');
  const [hours, setHours] = useState(48);
  const [look, setLook] = useState<Look>({ at: 'start' });
  const [reuse, setReuse] = useState<Reuse>(null);
  const [note, setNote] = useState<string | null>(null);
  const way = useWay();

  const stage = useRef<HTMLElement>(null);
  const floor = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const door = useRef<DoorHandle>(null);
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const typed = useRef<HTMLSpanElement>(null);
  const now = useRef({ side, stranger });
  now.current = { side, stranger };
  const money = useRef(book);
  money.current = book;
  const grains = useGrains({ stage, canvas, door, outer, inner, typed });
  const { cross, clear, cover, calm } = grains;

  /** Back to the wallet, or to the first screen for someone who has not opened the door yet. */
  const entered = useRef(false);
  const home = useCallback(() => {
    calm();
    setStranger(false);
    setSide(entered.current ? 'home' : 'intro');
  }, [calm]);
  // An address you look up has no door and nothing private yet.
  const own = side === 'own';
  const { grip, flare } = useScene({ stage, door, floor, side, stranger, open: book.door.open && !own, onDown: useCallback(() => setSide('activity'), []), onHome: home });

  const tell = useCallback((text: string) => setNote(text), []);
  useEffect(() => {
    if (!note) return;
    const gone = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(gone);
  }, [note]);

  /** Money that went through the door is seen going through it. Anything else is just there. */
  const show: Show = useCallback(
    async (change, id) => {
      const before = money.current;
      const after = change(before);
      const crosses = after.outside < before.outside && kept(after) > kept(before);
      const { side, stranger } = now.current;
      const done = () => {
        setBook(change);
        setPassing(null);
      };
      // The first look after signing can find the door open and money gone through it already.
      if (crosses && after.door.open && !before.door.open) {
        setBook((b) => ({ ...b, door: after.door }));
        await wait(1100);
      }
      if (crosses) setPassing(id ?? before.payments.findLast((p) => !p.gone)?.id ?? null);
      if (crosses && side === 'home' && !stranger && !still() && !document.hidden) {
        setTimeout(flare, 420);
        return cross(kept(after), done);
      }
      if (crosses) await wait(400);
      done();
    },
    [cross, flare],
  );

  const tour = useSample(!live, book, money, show);
  const real = useLive(live, book, money, show, tell);
  const source = live ? real : tour;

  /** Opens the sample's door and pays it once, so the first thing you see is a payment going through. */
  const enter = () => {
    entered.current = true;
    show((b) => ({ ...b, door: { ...b.door, open: true } }));
    setTimeout(() => setSide('home'), still() ? 0 : 520);
    setTimeout(tour.pay, still() ? 0 : 1700);
  };

  /** Goes on with a real wallet. Without `ask` it only does so if the wallet said yes before. */
  const connect = useCallback(
    async (found: Found, ask = true, onYes?: () => void) => {
      try {
        const live = await import('./lib/live');
        const next = await live.start(found, ask, onYes);
        if (!next) return;
        const memory = load(next.owner);
        const seen = memory && next.resume(memory);
        const blank: Book = { ...empty, address: next.owner };
        const first = seen ?? (await next.read(blank))(blank);
        last.set(found.id);
        entered.current = true;
        setBook(first);
        setLive(next);
        setTo(first.wallets[0]?.id ?? '');
        setAmount('10');
        setHours(0);
        setSide(first.door.open ? 'home' : 'door');
      } catch (error) {
        if (ask) tell(error instanceof Error ? error.message : 'That did not work. Try again.');
      }
    },
    [tell],
  );
  const leave = useCallback(() => {
    last.set(null);
    entered.current = false;
    setLive(null);
    setBook(sample);
    setSide('intro');
  }, []);

  useEffect(() => {
    const id = DESK && last.get();
    if (!id) return;
    let tried = false;
    return findWallets((all) => {
      const found = all.find((w) => w.id === id);
      if (!found || tried) return;
      tried = true;
      void connect(found, false);
    });
  }, [connect]);
  // A road takes a while to open, so that starts before there is anything to ask.
  useEffect(() => {
    if (!DIRECT && (early || side === 'connect')) void known.open().catch(() => {});
    // A quote comes next, and by then the desk should know this road.
    if (!DIRECT && live && side === 'send') void apart.fetch(`${DESK}/network`).catch(() => {});
  }, [live, side]);
  // The second road opens at a time of its own. Right after a payment, the time would tie it to the known address.
  const spendable = !!live && book.balance + book.arriving > 0;
  useEffect(() => {
    if (DIRECT || !spendable) return;
    const later = setTimeout(() => void apart.open().catch(() => {}), (5 + 40 * Math.random()) * 1000);
    return () => clearTimeout(later);
  }, [spendable]);
  // Before a payout, Noir's address must not have been seen next to anything else of the owner's.
  useEffect(() => {
    if (!live || side !== 'send') return setReuse(null);
    let on = true;
    const look = async () => {
      const found = await live.seenBefore(money.current, to);
      if (!on) return;
      setReuse(found);
      setTimeout(look, 1500);
    };
    void look();
    return () => {
      on = false;
    };
  }, [live, side, to]);
  // An address that was only typed in is forgotten again.
  useEffect(() => {
    if (side !== 'send' && side !== 'route') setBook((b) => (settled(b).length === b.wallets.length ? b : { ...b, wallets: settled(b) }));
  }, [side]);
  const first = book.wallets[0]?.id ?? '';
  const chosen = book.wallets.some((w) => w.id === to);
  useEffect(() => {
    if (!chosen) setTo(first);
  }, [chosen, first]);
  // Another account in the wallet is another door.
  useEffect(() => {
    if (!live) return;
    const changed = (accounts: readonly string[]) => {
      const next = accounts.find((a) => !inFront(a));
      if (!accounts.length) leave();
      else if (!next) tell(`That is one of your private wallets. Postern stays with ${short(live.owner)}.`);
      else if (next.toLowerCase() !== live.owner.toLowerCase()) void connect(live, false);
    };
    live.provider.on('accountsChanged', changed);
    return () => live.provider.removeListener('accountsChanged', changed);
  }, [live, connect, leave, tell]);

  // Whoever moves on does not wait for the grains: the crossing ends and the payment is through.
  useEffect(() => clear(), [side, clear]);
  // To a stranger the private balance is dust.
  useEffect(() => (stranger ? cover() : undefined), [stranger, cover]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && now.current.side !== 'intro') home();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [home]);

  const usd = Math.min(Number(amount) || 0, book.balance);
  const others = useMemo(() => book.wallets.flatMap((w) => (w.id === to ? [] : w.coming)), [book.wallets, to]);
  const parts = useMemo(() => plan(usd, hours, others.map((p) => p.at)), [usd, hours, others]);
  const leaving = total(parts);
  const over = Number(amount) > book.balance || leaving + cost(parts) > book.balance;

  const sent = () => {
    calm();
    setBook((b) => ({ ...b, wallets: b.wallets.map((w) => (w.id === to ? { ...w, typed: undefined } : w)) }));
    source.send(to, parts);
    setSide('home');
  };

  const add = (address: string) => {
    const known = book.wallets.find((w) => w.address.toLowerCase() === address.toLowerCase());
    if (known) return known.id;
    setBook((b) => {
      const wallets = settled(b);
      return { ...b, wallets: [...wallets, { id: address, name: `Wallet ${wallets.filter((w) => !w.linked).length + 1}`, address, usd: 0, holds: 'USDT', coming: [], came: [], typed: true }] };
    });
    source.meet?.(address);
    return address;
  };
  /** Money meant for a wallet goes on only when the owner says so. */
  const approve = () => {
    setTo(book.route);
    setAmount(book.waiting.toFixed(2));
    setSide('send');
  };
  /** What was typed the last time stays, as long as there is still enough for it. */
  const toSend = (id = to) => {
    setTo(id);
    if (over) setAmount(most(book.balance, 0) ? '10' : '');
    setSide('send');
  };
  const route = book.wallets.find((w) => w.id === book.route);
  const proving = book.wallets.find((w) => w.id === to);
  const title = stranger ? 'What a stranger sees' : side === 'door' && live && !book.door.open ? 'Open your door' : own && entered.current ? 'Wallet' : titles[side];
  const watch = { book, passing, onPass: source.pass };
  const close = (
    <button className="round" aria-label="Close" onClick={home}>
      <Icon name="close" />
    </button>
  );

  return (
    <main ref={stage} className="stage" data-side={side} data-stranger={stranger || undefined}>
      <div className="day" />

      <header className="bar">
        <Fade on={!title || inPrivate(side)} className="bar-home">
          <svg className="tile" viewBox="0 0 42 42" aria-hidden="true">
            <Mark />
          </svg>
          {entered.current && !own ? (
            <button className="who" onClick={() => setSide('own')}>
              {live ? <small data-way={way.state}>{way.word}</small> : <small>{source.name}</small>}
              <b>
                {short(book.address)}
                <Icon name="down" />
              </b>
              <span className="sr">Look up another address</span>
            </button>
          ) : (
            <strong className="name">Postern</strong>
          )}
          {side === 'intro' && (
            <button className="round" aria-label="Look up an address" onClick={() => setSide('own')}>
              <Icon name="search" />
              <span className="wide">Look up an address</span>
            </button>
          )}
          {entered.current && !own && (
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
        </Fade>
        <Fade on={!!title && !inPrivate(side)} className="bar-title">
          <h1>{title}</h1>
          {close}
        </Fade>
      </header>

      <section className="public" aria-label="What anyone can see">
        <Fade on={side === 'intro' || (side === 'connect' && !entered.current)} className="welcome">
          <h1>Private money for a public address</h1>
          <p>People pay the BNB address they already know. Postern moves it through shielded ZEC into wallets with no direct link back on chain.</p>
        </Fade>
        <Fade on={side !== 'intro' && side !== 'connect' && (!own || look.at === 'read')} className="hero">
          <p className="label">{own ? 'Anyone can see' : 'Public balance'}</p>
          <Figure ref={outer} value={own && look.at === 'read' ? look.found.total : book.outside} />
          <Fade on={!stranger && !own} className="under">
            <Status {...watch} payment={source.payment} paying={source.paying} onPay={source.pay} />
          </Fade>
        </Fade>
        <Fade on={stranger || side === 'activity'} className="pane activity" role="region" aria-label="Payments" tabIndex={0}>
          <Activity {...watch} stranger={stranger} />
        </Fade>
        <Fade on={inPublic(side) && side !== 'activity' && !stranger} className="pane">
          {side === 'paid' && <GetPaid address={book.address} />}
          {side === 'door' && (
            <DoorRules book={book} rules={source.rules} signing={source.signing} onSign={() => source.signing?.sign().then((done) => done && home())} onDoor={source.rule} />
          )}
          {own && (
            <Own
              look={look}
              onLook={setLook}
              account={entered.current && DESK ? { name: source.name, icon: source.icon, address: book.address, live: !!live } : undefined}
              onAccount={live ? leave : () => setSide('connect')}
            />
          )}
        </Fade>
      </section>

      <section className="night" aria-label="What only you can see">
        <div className="floor" aria-hidden="true">
          <canvas ref={floor} />
        </div>
        <Fade on={side === 'intro'} className="welcome-actions">
          {DESK ? (
            <>
              <button className="button gold" onClick={() => setSide('connect')}>
                Connect a wallet
              </button>
              <button className="button glass" onClick={enter}>
                Look around first
              </button>
              <p>On the BNB and Zcash test networks. No real money moves.</p>
            </>
          ) : (
            <>
              <button className="button gold" onClick={enter}>
                Open the door
              </button>
              <p>Sample money. Nothing here is real yet.</p>
            </>
          )}
        </Fade>
        <Fade on={inPrivate(side)} className="night-bar">
          <h1>{titles[side]}</h1>
          {close}
        </Fade>
        <Fade on={side !== 'intro' && side !== 'connect'} className="hero">
          {side !== 'send' && <p className="label">Private balance</p>}
          {side === 'send' ? <Amount ref={typed} value={amount} over={over} label="Amount to send, in dollars" onChange={setAmount} /> : <Figure ref={inner} value={own ? 0 : kept(book)} />}
          <Fade on={!own} className="under">
            {side === 'send' ? (
              <button className="chip" onClick={() => setAmount(String(most(book.balance, hours)))}>
                ${dollars(book.balance)} shielded
                <b>Max</b>
              </button>
            ) : (
              <button className="chip" disabled={stranger} aria-expanded={side === 'route'} onClick={() => setSide(side === 'route' ? 'home' : 'route')}>
                {route ? `New money goes to ${route.name}` : 'New money stays here'}
                <Icon name="down" />
              </button>
            )}
          </Fade>
        </Fade>
        <Fade on={side !== 'intro' && !own && !stranger} className="night-body" role="region" aria-label={side === 'send' ? 'Where it goes' : 'Your wallets'} tabIndex={0}>
          {inPrivate(side) || <Wallets book={book} asking={source.asking} onApprove={approve} onSend={toSend} onPart={source.sendPart} />}
          {side === 'connect' && <Connect onPick={connect} picked={picked} />}
          {side === 'send' && <Send book={book} reuse={reuse} to={to} hours={hours} parts={parts} left={usd - leaving} others={others} onTo={setTo} onHours={setHours} onAdd={add} onDrop={source.dropPart} onProve={() => setSide('prove')} />}
          {side === 'prove' && proving && source.prove && <Prove key={proving.id} book={book} wallet={proving} onSign={source.prove} />}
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
        </Fade>
        <Fade on={stranger} className="nobody">
          <p>
            <Icon name="hidden" />
            Nothing on this side is public.
          </p>
        </Fade>
      </section>

      <div className="wall" {...grip}>
        <button className="door" disabled={stranger || side === 'intro' || side === 'connect'} onClick={() => setSide(side === 'door' ? 'home' : 'door')}>
          <span className="sr">{book.door.open ? 'The door is open.' : 'The door is shut.'} Its rules.</span>
          <Door ref={door} />
          <Fade on={side === 'home' || side === 'route'} className="flanks">
            <span>
              <small>Door</small>
              {book.door.open ? 'Open' : 'Shut'}
            </span>
            <span>
              <small>Today</small>${round(book.used)} of ${round(book.door.perDay)}
            </span>
          </Fade>
        </button>
      </div>

      <Fade on={!stranger && side !== 'intro' && side !== 'connect' && !own} className="dock-place">
        <Dock
          sliding={side === 'send'}
          ready={parts.length > 0 && !over && !!to && !reuse}
          word={over ? 'More than is shielded' : !to ? 'Add a wallet first' : reuse ? 'A new address first' : parts.length ? `Slide to send $${leaving.toLocaleString('en-US')}` : 'Enter an amount'}
          onReceive={() => setSide(side === 'paid' ? 'home' : 'paid')}
          onSend={() => toSend()}
          onSlide={grains.pour}
          onCancel={calm}
          onSent={sent}
        />
      </Fade>
      {note && (
        <p className="toast" role="alert" key={note}>
          {note}
        </p>
      )}
      <canvas ref={canvas} className="grains" aria-hidden="true" />
    </main>
  );
}
