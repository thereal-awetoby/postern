import type { SetupMixTunnelOpts } from '@nymproject/mix-fetch';
import { ECHOES, RESOLVERS, TRACE } from './hosts.ts';

/**
 * Nym sends all the time, so nobody can tell when there is something to say. That is about 7 MB a
 * minute. On a phone only a tenth of it is left.
 */
export const PHONE = matchMedia('(pointer: coarse)').matches;

export const SECOND = 1000;
const pause = (seconds: number) => new Promise<undefined>((done) => setTimeout(done, seconds * SECOND));

/** What road.html offers the page around it. */
interface Inside extends Window {
  nym?: { setupMixTunnel(options: SetupMixTunnelOpts): Promise<void>; mixFetch: typeof fetch };
}

/** Asks a node which chain it is on. That says nothing about whoever asks. */
const HELLO: RequestInit = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' };

/**
 * A Nym client in a hidden frame, so with a way into the mixnet and an exit of its own. The page
 * around it is not allowed to connect to anything.
 */
export class Tunnel {
  /** what to do when the exit has stopped working */
  onSilence?: () => void;

  private readonly frame = document.createElement('iframe');
  private readonly over = new AbortController();
  /** the last question to each service, and when that was */
  private readonly lanes = new Map<string, { answer: Promise<unknown>; at: number }>();
  /** the services that have answered */
  private readonly met = new Set<string>();
  /** the one that knows the address of the exit */
  private echo = TRACE;
  private checking = false;

  /** The first question goes to 1.1.1.1, or to others where that one cannot be reached. */
  constructor(readonly others: boolean) {}

  async open(name: string, clientId: string) {
    const { frame } = this;
    [frame.src, frame.name, frame.hidden] = ['road.html', name, true];
    document.body.append(frame);
    await new Promise((done) => (frame.onload = done));
    const [first, second, last] = RESOLVERS;
    const dohEndpoints = this.others ? [second, first, last] : RESOLVERS;
    await this.within(45, this.nym.setupMixTunnel({ clientId, iprMaxAttempts: 4, disablePoissonTraffic: PHONE, dohEndpoints }));
  }

  close() {
    this.frame.remove();
    this.over.abort(new Error('Nym lost the connection. Try again.'));
  }

  /** Whether anything has ever come back. */
  get alive() {
    return this.met.size > 0;
  }

  /**
   * Like fetch(). Nym keeps one connection to each service. Two questions at once would need two, and
   * a new one takes several times as long as an answer. So each waits for the one before, unless that hangs.
   */
  ask(url: string, init?: RequestInit) {
    const { host } = new URL(url);
    const turn = Promise.race([this.lanes.get(host)?.answer, pause(15)]);
    const answer = this.within(60, turn.then(() => this.send(host, url, init)));
    this.lanes.set(host, { answer: answer.catch(() => {}), at: Date.now() });
    return answer;
  }

  /** Says hello to a node, and again when it was left alone for a while, before it hangs up. */
  greet(node: string) {
    const { host } = new URL(node);
    const hello = () => {
      if (Date.now() - (this.lanes.get(host)?.at ?? 0) > 40 * SECOND) void this.ask(node, HELLO).catch(() => {});
    };
    hello();
    const again = setInterval(hello, 10 * SECOND);
    this.over.signal.addEventListener('abort', () => clearInterval(again));
  }

  /**
   * The IP address the other side sees, or nothing if the exit is a dead one. Whichever service says so
   * first is believed, and the next one is asked when one fails or is slow.
   */
  async address() {
    let hear!: (ip: string) => void;
    const heard = new Promise<string>((done) => (hear = done));
    for (const [i, echo] of (this.others ? [...ECHOES, TRACE] : [TRACE, ...ECHOES]).entries()) {
      const asked = this.ask(echo)
        .then((answer) => answer.text())
        .then((said) => {
          const ip = /^(?:ip=)?([\da-f.:]{7,45})$/im.exec(said.trim())?.[1];
          if (!ip) return;
          this.echo = echo;
          hear(ip);
        })
        .catch(() => {});
      const ip = await Promise.race([heard, asked, pause(i ? 10 : 6)]);
      if (ip || (i && !this.alive)) return ip;
    }
    return Promise.race([heard, pause(10)]);
  }

  private get nym() {
    return (this.frame.contentWindow as Inside).nym!;
  }

  private async send(host: string, url: string, init?: RequestInit): Promise<Response> {
    // Whoever has answered before does it in a second or two. The first time can take twenty.
    const met = this.met.has(host);
    const start = performance.now();
    const doubt = setTimeout(this.check, (met ? 6 : 20) * SECOND);
    try {
      const answer = await this.within(met ? 15 : 45, this.nym.mixFetch(url, init));
      this.met.add(host);
      return answer;
    } catch (error) {
      // A service hangs up when it hears nothing for long, and Nym finds out only when it uses that
      // connection again. What fails faster than anything gets through Nym was never sent.
      if (this.met.delete(host) && performance.now() - start < 100) return this.send(host, url, init);
      void this.check();
      throw error;
    } finally {
      clearTimeout(doubt);
    }
  }

  /** An exit can stop working while others are fine. One that does not answer the simplest question is given up. */
  private check = async () => {
    if (this.checking || !this.onSilence || this.over.signal.aborted) return;
    this.checking = true;
    const answers = await Promise.race([this.nym.mixFetch(this.echo).then(() => true, () => false), pause(10)]);
    this.checking = false;
    if (!answers) this.onSilence();
  };

  /** Waits this many seconds, or until the tunnel is closed. A frame that is gone never answers. */
  private within<T>(seconds: number, job: Promise<T>) {
    const over = AbortSignal.any([AbortSignal.timeout(seconds * SECOND), this.over.signal]);
    const late = new Promise<never>((_, fail) => {
      if (over.aborted) fail(over.reason);
      over.addEventListener('abort', () => fail(over.reason), { once: true });
    });
    return Promise.race([job, late]);
  }
}
