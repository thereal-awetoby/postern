import type { Book, Rules } from './book';
import type { Task } from './lib/live';
import type { Hex } from 'viem';
import type { Part } from './plan';
import type { Claim } from './proof';

/** Puts a new state on the page. `passing` is the payment that is going through, if one is. */
export type Show = (change: (b: Book) => Book, passing?: string) => Promise<void>;

/** Where the money on the page comes from: the tour, or a real wallet on the test networks. */
export interface Source {
  /** what the wallet is called */
  name: string;
  icon?: string;
  /** what one test payment is, in dollars */
  payment: number;
  /** one is on its way */
  paying?: boolean;
  /** the rules on the page, with changes that are not signed yet */
  rules: Rules;
  /** Only a real wallet has to sign. */
  signing?: {
    /** the signatures under way */
    task: Task | null;
    /** there is something to sign */
    changed: boolean;
    /** Signs the rules on the page. True once they are on chain. */
    sign: () => Promise<boolean>;
    /** Takes the Zcash address from Noir Wallet, if it is in this browser. */
    noir?: () => void;
  };
  /** the part that waits for a yes in the Zcash wallet */
  asking?: string | null;
  /** Someone else pays the address. */
  pay: () => void;
  /** Lets one payment through by hand. */
  pass: (id: string) => void;
  rule: (change: Partial<Rules>) => void;
  /** Finds out whether a wallet that was just added has a past. */
  meet?: (address: string) => void;
  /** Plans these parts for a wallet, and sends the ones that are due. */
  send: (wallet: string, parts: Part[]) => void;
  /** Sends one part whose time has come, or takes one off the plan. */
  sendPart?: (wallet: string, part: Part) => void;
  dropPart?: (wallet: string, part: Part) => void;
  /** Signs a proof of where money came from. */
  prove?: (claim: Claim, by: 'known' | 'wallet') => Promise<Hex | null>;
}
