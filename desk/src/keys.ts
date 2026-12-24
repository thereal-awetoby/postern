import { ed25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes, isHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

/** Everything the desk owns is made from one secret, so there is one thing to keep safe. */
export function keysFrom(secret: string | undefined) {
  if (!isHex(secret) || secret.length !== 66) throw new Error('DESK_SECRET has to be 0x and 64 hex digits');
  const make = (use: string) => hkdf(sha256, hexToBytes(secret), undefined, `postern desk, ${use}`, 32);
  const quotes = make('quotes');
  return {
    /** signs quotes, the way NEAR signs its own */
    quotes,
    quotesPublic: bytesToHex(ed25519.getPublicKey(quotes)),
    /** pays for gas, and pays out on BNB testnet */
    bnb: privateKeyToAccount(bytesToHex(make('bnb'))),
    /** Every quote is paid at an address of its own. Made from the quote, so nothing has to be stored. */
    deposit: (quote: string) => privateKeyToAccount(bytesToHex(make(`deposit ${quote}`))),
  };
}

export type Keys = ReturnType<typeof keysFrom>;
