import { useSyncExternalStore } from 'react';
import { SECOND, Tunnel } from './tunnel.ts';

/** direct.html is this same page without Nym, for whoever decides to go on that way. */
export let DIRECT = document.documentElement.dataset.route === 'direct';
/** The same for a page that is about one question, and need not be loaded again to ask it. */
export const goDirect = () => (DIRECT = true);

const TRIES = 6;
const UNREACHABLE = 'Nym cannot be reached, so nothing was sent.';

/** A road is slow when it is still opening after longer than it usually takes. */
export type State = 'closed' | 'opening' | 'slow' | 'open' | 'down';

const watching = new Set<() => void>();
/** whether the next tunnel should ask its first questions elsewhere, because one got no answer */
let others = false;

/** One way out of this page, through Nym. It opens when there is something to ask, and finds another exit when one fails. */
class Road {
  state: State = 'closed';
  /** the IP address the other side sees */
  exit = '';
  /** how long the last opening took */
  took = 0;
  /**
   * The node it greets as soon as it is open. The first answer from a service takes many times as long
   * as the next ones, so that one is out of the way before there is anything to ask.
   */
  node = '';

  private client = '';
  private tunnel?: Tunnel;
  private opening?: Promise<Tunnel>;
  private looked?: Promise<boolean>;
  private gaveUp = 0;
  /** how many exits in a row were of no use */
  private duds = 0;

  constructor(
    private readonly name: string,
    /** A sure road is only used once it is known that no other road has the same exit. */
    private readonly sure: boolean,
  ) {}

  /** Like fetch(), through Nym. If Nym cannot be reached, nothing is sent. */
  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (DIRECT) return fetch(input, init);
    return (await this.open()).ask(String(input), init);
  };

  /** Gets the road ready before there is anything to send. */
  open() {
    if (Date.now() - this.gaveUp < 20 * SECOND) return Promise.reject(new Error(UNREACHABLE));
    return (this.opening ??= this.build());
  }

  retry() {
    this.gaveUp = 0;
    void this.open().catch(() => {});
  }

  close(state: State = 'closed') {
    this.tunnel?.close();
    this.tunnel = this.opening = this.looked = undefined;
    this.exit = '';
    this.tell(state);
  }

  private async build() {
    const start = performance.now();
    this.tell('opening');
    const slow = setTimeout(() => this.state === 'opening' && this.tell('slow'), 25 * SECOND);
    this.client ||= await freeName(this.name);
    for (let i = 0; i < TRIES; i++) {
      const tunnel = (this.tunnel = new Tunnel(others));
      const up = await tunnel.open(this.name, this.client).then(
        () => true,
        () => false,
      );
      if (up) {
        const looked = (this.looked = this.look(tunnel));
        void looked.then((good) => {
          if (this.tunnel !== tunnel) return;
          tunnel.onSilence = () => this.giveUp(tunnel);
          if (good) this.duds = 0;
          if (good && this.node) tunnel.greet(this.node);
          if (!good && !this.sure) this.giveUp(tunnel);
        });
        // The first questions do not have to wait for that, unless this has to be a sure road.
        if (!this.sure || (await looked)) {
          this.took = performance.now() - start;
          clearTimeout(slow);
          this.tell('open');
          return tunnel;
        }
      }
      this.giveUp(tunnel);
    }
    clearTimeout(slow);
    this.fail();
    throw new Error(UNREACHABLE);
  }

  /** Finds out which address the other side sees. That also tells a working exit from a dead one. */
  private async look(tunnel: Tunnel) {
    const exit = await tunnel.address();
    if (exit && this.sure) await known.looked;
    if (this.tunnel !== tunnel) return false;
    if (!exit) {
      others = !tunnel.others;
      return tunnel.alive && !this.sure;
    }
    this.exit = exit;
    this.tell(this.state);
    return !roads.some((r) => r !== this && r.exit === exit);
  }

  /** Nym's client would stick to its gateway. Without its keys it picks another one. */
  private giveUp(tunnel: Tunnel) {
    tunnel.close();
    indexedDB.deleteDatabase(`wasm-client-storage-${this.client}`);
    if (this.state !== 'open' || this.tunnel !== tunnel) return;
    if (++this.duds === 3) return this.fail();
    this.close();
    if (!document.hidden) void this.open().catch(() => {});
  }

  /** Says that Nym cannot be reached. The next question tries again, if it does not come at once. */
  private fail() {
    this.gaveUp = Date.now();
    this.duds = 0;
    this.close('down');
  }

  private tell(state: State) {
    this.state = state;
    watching.forEach((f) => f());
  }
}

/** For everything about the address people know: its balance, its door, and quotes for money on the way in. */
export const known = new Road('known', false);
/** For everything about the owner's other wallets, and quotes for money on the way out. */
export const apart = new Road('apart', true);
const roads = [known, apart];

let hiddenAt = 0;
let hidden: ReturnType<typeof setTimeout>;
const closeAll = () => roads.forEach((r) => r.state === 'open' && r.close());
document.addEventListener('visibilitychange', () => {
  clearTimeout(hidden);
  // Nobody is looking, so there is no need to go on sending. A phone may have cut the connection meanwhile.
  if (document.hidden) [hiddenAt, hidden] = [Date.now(), setTimeout(closeAll, 120 * SECOND)];
  else if (Date.now() - hiddenAt > 60 * SECOND) closeAll();
});

/** Follows both roads. The text makes React draw again only when something changed. */
export function useRoads() {
  useSyncExternalStore(
    (f) => (watching.add(f), () => watching.delete(f)),
    () => roads.map((r) => `${r.state} ${r.exit}`).join(),
  );
  return { known, apart };
}

/** Nym keeps a client's keys in the browser, under its name. Two tabs must not use one client at once. */
async function freeName(road: string) {
  for (let i = 1; ; i++) {
    const name = `postern-${road}-${i}`;
    // The lock is held for as long as this page lives.
    const mine = await new Promise((done) => void navigator.locks.request(name, { ifAvailable: true }, (lock) => (done(!!lock), lock ? new Promise(() => {}) : undefined)));
    if (mine) return name;
  }
}
