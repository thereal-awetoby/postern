import type { SetupMixTunnelOpts } from '@nymproject/mix-fetch';
import { useSyncExternalStore } from 'react';
import { ECHOES } from './hosts.ts';

/** direct.html is this same page without Nym, for whoever decides to go on that way. */
export let DIRECT = document.documentElement.dataset.route === 'direct';
/** The same for a page that is about one question, and need not be loaded again to ask it. */
export const goDirect = () => (DIRECT = true);

/**
 * Nym sends all the time, so nobody can tell when there is something to say. That is about 7 MB a
 * minute. On a phone only a tenth of it is left.
 */
export const PHONE = matchMedia('(pointer: coarse)').matches;

const TRIES = 6;
const SECOND = 1000;
const UNREACHABLE = 'Nym cannot be reached, so nothing was sent.';

/** What road.html offers the page around it. */
interface Inside extends Window {
  nym?: { setupMixTunnel(options: SetupMixTunnelOpts): Promise<void>; mixFetch: typeof fetch };
}

/** A road is slow when it is still opening after longer than it usually takes. */
export type State = 'closed' | 'opening' | 'slow' | 'open' | 'down';

const watching = new Set<() => void>();

/**
 * One way out of this page: a hidden frame with a Nym client of its own, so with its own way into
 * the mixnet and its own exit. The page around it is not allowed to connect to anything.
 */
class Road {
  state: State = 'closed';
  /** the IP address the other side sees */
  exit = '';
  /** how long the last opening took */
  took = 0;

  private client = '';
  private frame?: HTMLIFrameElement;
  private opening?: Promise<typeof fetch>;
  private looked?: Promise<boolean>;
  private closing = new AbortController();
  private failed = 0;
  private gaveUp = 0;

  constructor(
    private readonly name: string,
    /** A sure road is only used once it is known that no other road has the same exit. */
    private readonly sure: boolean,
  ) {}

  /** Like fetch(), through Nym. If Nym cannot be reached, nothing is sent. */
  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (DIRECT) return fetch(input, init);
    const mixFetch = await this.open();
    try {
      const answer = await this.within(45 * SECOND, mixFetch(String(input), init));
      this.failed = 0;
      return answer;
    } catch (error) {
      // An exit can stop working while others are fine. The next request gets a new one.
      if (++this.failed >= 3) this.close();
      throw error;
    }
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
    this.frame?.remove();
    this.closing.abort(new Error('That way through Nym was closed.'));
    this.closing = new AbortController();
    this.opening = this.looked = undefined;
    this.failed = 0;
    this.exit = '';
    this.tell(state);
  }

  private async build() {
    const start = performance.now();
    this.tell('opening');
    const slow = setTimeout(() => this.state === 'opening' && this.tell('slow'), 25 * SECOND);
    this.closing.signal.addEventListener('abort', () => clearTimeout(slow));
    this.client ||= await freeName(this.name);
    for (let i = 0; i < TRIES; i++) {
      const mixFetch = await this.tunnel().catch(() => null);
      if (mixFetch) {
        this.looked = this.look(mixFetch);
        // The first questions do not have to wait for the answer, unless this has to be a sure one.
        if (!this.sure) void this.looked.then((good) => good || this.close());
        if (!this.sure || (await this.looked)) {
          this.took = performance.now() - start;
          clearTimeout(slow);
          this.tell('open');
          return mixFetch;
        }
      }
      // The client would stick to its gateway. Without its keys it picks another one.
      this.frame?.remove();
      indexedDB.deleteDatabase(`wasm-client-storage-${this.client}`);
    }
    this.gaveUp = Date.now();
    this.close('down');
    throw new Error(UNREACHABLE);
  }

  private async tunnel() {
    const frame = (this.frame = document.createElement('iframe'));
    frame.src = 'road.html';
    frame.name = this.name;
    frame.hidden = true;
    document.body.append(frame);
    await new Promise((done) => (frame.onload = done));
    const { nym } = frame.contentWindow as Inside;
    await this.within(45 * SECOND, nym!.setupMixTunnel({ clientId: this.client, iprMaxAttempts: 4, disablePoissonTraffic: PHONE }));
    return nym!.mixFetch;
  }

  /** Finds out which address the other side sees. That also tells a working exit from a dead one. */
  private async look(mixFetch: typeof fetch) {
    let alive = false;
    for (const echo of ECHOES) {
      const said = await this.within(15 * SECOND, mixFetch(echo).then((r) => r.text())).catch(() => null);
      alive ||= said !== null;
      if (!said || !/^[\da-f.:]{7,45}$/i.test(said.trim())) continue;
      if (this.sure) await known.looked;
      this.exit = said.trim();
      this.tell(this.state);
      return !roads.some((r) => r !== this && r.exit === this.exit);
    }
    return alive && !this.sure;
  }

  /** Waits this long, or until the road is closed. A frame that is gone never answers. */
  private within<T>(ms: number, job: Promise<T>) {
    const over = AbortSignal.any([AbortSignal.timeout(ms), this.closing.signal]);
    return Promise.race([job, new Promise<never>((_, fail) => over.addEventListener('abort', () => fail(over.reason), { once: true }))]);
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
