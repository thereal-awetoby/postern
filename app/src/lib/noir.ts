import { getNoirWallet, type ZcashClient } from '@noir-wallet/sdk';
import { shielded } from '../zcash.ts';

/** The Zcash half of Noir Wallet. */
export class Noir {
  constructor(
    private readonly zcash: ZcashClient,
    /** its address, with only the shielded part */
    readonly address: string,
  ) {}

  /** The shielded ZEC in the wallet, or nothing while it is locked. */
  async balance() {
    const { shielded } = await this.zcash.getBalance().catch(() => ({ shielded: null }));
    return shielded === null ? null : Number(shielded);
  }

  /** Asks the owner to send ZEC, and returns the transaction's id. */
  send(to: string, zec: string, memo?: string) {
    return this.zcash.sendTransaction({ to, amount: zec, memo, fundingSource: 'shielded' });
  }
}

/** Is it in this browser? */
export const hasNoir = () => 'noirwallet' in window;

/** Asks Noir for its Zcash side. Without `ask` it only looks whether the owner said yes before. */
export async function connectNoir(ask: boolean): Promise<Noir | null> {
  const wallet = getNoirWallet();
  if (!wallet) return null;
  const found = await (ask ? wallet.zcash.connect() : wallet.zcash.getAccounts().catch(() => null));
  if (!found) return null;
  const kept = shielded(found.shielded);
  if (!kept?.address.startsWith('utest1')) {
    if (!ask) return null;
    throw new Error('Noir is on the live network. Switch it to Testnet in its Developer Settings.');
  }
  return new Noir(wallet.zcash, kept.address);
}
