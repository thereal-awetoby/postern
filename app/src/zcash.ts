import { blake2b } from '@noble/hashes/blake2.js';
import { bech32m } from '@scure/base';

// A unified address (ZIP 316) is a bundle of addresses in one string. Anyone can take it apart.
const ORCHARD = 3;

const text = (s: string) => new TextEncoder().encode(s);
const xor = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => v ^ b[i]);
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));

function h(i: number, u: Uint8Array, length: number) {
  return blake2b(u, { dkLen: length, personalization: join(text('UA_F4Jumble_H'), Uint8Array.of(i, 0, 0)) });
}
function g(i: number, u: Uint8Array, length: number) {
  const blocks = Array.from({ length: Math.ceil(length / 64) }, (_, j) =>
    blake2b(u, { dkLen: 64, personalization: join(text('UA_F4Jumble_G'), Uint8Array.of(i, j & 255, j >> 8)) }),
  );
  return join(...blocks).slice(0, length);
}

/** F4Jumble spreads every byte over the whole string, so a small typo ruins all of it. */
function jumble(m: Uint8Array) {
  const n = Math.min(64, m.length >> 1);
  const [a, b] = [m.slice(0, n), m.slice(n)];
  const x = xor(b, g(0, a, b.length));
  const y = xor(a, h(0, x, n));
  const d = xor(x, g(1, y, b.length));
  return join(xor(y, h(1, d, n)), d);
}
function unjumble(m: Uint8Array) {
  const n = Math.min(64, m.length >> 1);
  const [c, d] = [m.slice(0, n), m.slice(n)];
  const y = xor(c, h(1, d, n));
  const x = xor(d, g(1, y, d.length));
  const a = xor(y, h(0, x, n));
  return join(a, xor(x, g(0, a, x.length)));
}

const padding = (prefix: string) => join(text(prefix), new Uint8Array(16 - prefix.length));

/** The addresses inside a unified address by type, or null when the string is not a whole one. */
export function open(address: string): Map<number, Uint8Array> | null {
  try {
    const { prefix, words } = bech32m.decode(address as `${string}1${string}`, false);
    const raw = unjumble(bech32m.fromWords(words));
    const end = raw.length - 16;
    if ((prefix !== 'u' && prefix !== 'utest') || padding(prefix).some((v, i) => v !== raw[end + i])) return null;
    const found = new Map<number, Uint8Array>();
    let at = 0;
    const number = () => {
      const first = raw[at++];
      if (first < 253) return first;
      const size = 2 ** (first - 252);
      let n = 0;
      for (let i = 0; i < size; i++) n += raw[at++] * 256 ** i;
      return n;
    };
    while (at < end) {
      const type = number();
      const length = number();
      if (found.has(type) || at + length > end) return null;
      found.set(type, raw.slice(at, (at += length)));
    }
    return found;
  } catch {
    return null;
  }
}

export interface Shielded {
  address: string;
  /** other addresses were bundled in, and are left out */
  trimmed: boolean;
}

/**
 * Writes a unified address again with only its Orchard receiver, which is the one NEAR pays. The
 * money reaches the same wallet, and a public address bundled in with it is no longer on show.
 * Without an Orchard receiver the ZEC would arrive in public, so there is nothing to return.
 */
export function shielded(address: string): Shielded | null {
  const found = open(address);
  const orchard = found?.get(ORCHARD);
  if (!found || orchard?.length !== 43) return null;
  const prefix = address.slice(0, address.lastIndexOf('1'));
  const raw = join(Uint8Array.of(ORCHARD, 43), orchard, padding(prefix));
  return { address: bech32m.encode(prefix, bech32m.toWords(jumble(raw)), false), trimmed: found.size > 1 };
}
