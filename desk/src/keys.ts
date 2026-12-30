import { ed25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha2';
import { entropyToMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { bytesToHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

/** Everything the desk owns is made from one secret, so there is one thing to keep safe. */
export function keysFrom(secret: string) {
  if (secret.length < 32) throw new Error('DESK_SECRET has to be at least 32 random characters');
  const make = (use: string) => hkdf(sha256, secret, undefined, `postern desk, ${use}`, 32);
  const quotes = make('quotes');
  const seal = make('seal');
  return {
    /** signs quotes, the way NEAR signs its own */
    quotes,
    quotesPublic: bytesToHex(ed25519.getPublicKey(quotes)),
    /** pays for gas, and pays out on BNB testnet */
    bnb: privateKeyToAccount(bytesToHex(make('bnb'))),
    /** its own wallet that makes a trip every day, and the new wallets those trips end in */
    walker: privateKeyToAccount(bytesToHex(make('walker'))),
    fresh: (trip: string) => privateKeyToAccount(bytesToHex(make(`walker ${trip}`))),
    /** the words of its shielded Zcash wallet */
    zcash: entropyToMnemonic(make('zcash'), wordlist),
    /** Every quote is paid at an address of its own. Made from the quote, so nothing has to be stored. */
    deposit: (quote: string) => privateKeyToAccount(bytesToHex(make(`deposit ${quote}`))),
    /** Marks a text as the desk's own. Nobody else can make one, or tell what it was made from. */
    seal: (text: string): Hex => bytesToHex(hmac(sha256, seal, text)),
  };
}

export type Keys = ReturnType<typeof keysFrom>;
