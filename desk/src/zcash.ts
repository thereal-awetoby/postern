import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bytesToHex, formatUnits } from 'viem';

interface Setup {
  /** zcash-devtool, the command line wallet of the Zcash developers */
  tool: string;
  /** where the wallet keeps its files. They can be lost, and are read from the chain again. */
  dir: string;
  /** the words the wallet is made from */
  words: string;
  /** a block from before the wallet's first payment */
  birthday: number;
  server: string;
  /** what else a private network needs */
  network?: string[];
}

export interface Payment {
  to: string;
  zatoshis: number;
  memo: string;
}

export interface Note {
  txid: string;
  zatoshis: number;
  memo: string;
  /** it is in a block */
  mined: boolean;
}

interface Row {
  txid: Uint8Array;
  value: number;
  memo: Uint8Array | null;
  mined: number;
}

/** Several payments as one link, the way ZIP 321 writes them. */
const request = (payments: Payment[]) =>
  `zcash:?${payments.map(({ to, zatoshis, memo }, i) => `address.${i + 1}=${to}&amount.${i + 1}=${formatUnits(BigInt(zatoshis), 8)}&memo.${i + 1}=${Buffer.from(memo).toString('base64url')}`).join('&')}`;

/** The desk's own shielded wallet. */
export class Zcash {
  private readonly setup: Setup;
  private last: Promise<unknown> = Promise.resolve();
  /** an address of this wallet with nothing but its shielded part */
  address = '';

  constructor(setup: Setup) {
    this.setup = setup;
  }

  /** Makes the wallet from its words if its files are not there, and reads the chain up to now. */
  async start() {
    const { dir, words, birthday, network = ['-n', 'test'] } = this.setup;
    if (!existsSync(join(dir, 'keys.toml'))) {
      await this.run(['restore-mnemonic', '--name', 'desk', '-i', this.identity, '--birthday', String(birthday), ...network, ...this.at], words).catch((error) => {
        // Half a wallet would be taken for a whole one next time.
        rmSync(dir, { recursive: true, force: true });
        throw error;
      });
    }
    await this.sync();
    const said = await this.run(['generate-address', '--pool', 'orchard']);
    this.address = /Address: (\S+)/.exec(said)![1];
  }

  /** Reads what is new on the chain, memos included. */
  async sync() {
    await this.run(['sync', '--enhance', ...this.at]);
  }

  /**
   * Pays shielded addresses in one transaction, and returns its id. On a small server a proof takes
   * two minutes, and it takes hardly more for several people than for one.
   */
  async send(payments: Payment[]) {
    const [{ to, zatoshis, memo }] = payments;
    const what =
      payments.length === 1
        ? ['send', '--address', to, '--value', String(zatoshis), '--memo', memo, '--min-confirmations', '1']
        : ['pay', '--payment-uri', request(payments), '--disable-confirmation'];
    // Change is split up, so the next payment does not have to wait for this one to be mined.
    const said = await this.run([...what, '-i', this.identity, '--target-note-count', '8', '--min-split-output-value', '2000000', ...this.at]);
    const txid = said.trim().split('\n').at(-1)!;
    if (!/^[0-9a-f]{64}$/.test(txid)) throw new Error('the Zcash wallet gave no transaction id');
    return txid;
  }

  /** What this wallet has paid others. A payment that never got into a block runs out after an hour, and is left out then. */
  sent() {
    return this.notes('from_account_uuid IS NOT NULL AND is_change = 0 AND NOT IFNULL(expired_unmined, 0)');
  }

  /** What others have paid this wallet, once it is in a block. */
  received() {
    return this.notes('from_account_uuid IS NULL').filter((n) => n.mined);
  }

  /** What can be spent right now, in zatoshis. */
  async spendable() {
    const balance = JSON.parse(await this.run(['balance', '--json', '--min-confirmations', '1'])) as Record<string, number>;
    return balance.ironwood_spendable + balance.orchard_spendable;
  }

  private notes(where: string): Note[] {
    const db = new DatabaseSync(join(this.setup.dir, 'data.sqlite'), { readOnly: true });
    try {
      const rows = db.prepare(`SELECT txid, value, memo, tx_mined_height IS NOT NULL AS mined FROM v_tx_outputs JOIN v_transactions USING (txid) WHERE ${where}`).all() as unknown as Row[];
      return rows.map(({ txid, value, memo, mined }): Note => {
        const text = new TextDecoder().decode(memo ?? undefined).replace(/\0+$/, '');
        return { txid: bytesToHex(txid.toReversed()).slice(2), zatoshis: value, memo: text, mined: !!mined };
      });
    } finally {
      db.close();
    }
  }

  private get identity() {
    return `${this.setup.dir}.key`;
  }

  private get at() {
    return ['-s', this.setup.server];
  }

  /** Runs the tool. One at a time, because they share the wallet's files. */
  private run(args: string[], input = '') {
    const turn = () => this.now(args, input);
    const mine = this.last.then(turn, turn);
    this.last = mine;
    return mine;
  }

  private now(args: string[], input: string) {
    const { tool, dir } = this.setup;
    return new Promise<string>((done, failed) => {
      const child = spawn(tool, ['wallet', '-w', dir, ...args]);
      // Proofs are heavy. On a small server the desk has to keep answering meanwhile.
      if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_LOW);
      let [out, err] = ['', ''];
      child.stdout.on('data', (part) => (out += part));
      child.stderr.on('data', (part) => (err += part));
      child.on('error', failed);
      child.on('close', (code) => (code === 0 ? done(out) : failed(new Error(`${args[0]}: ${err.trim().split('\n').at(-1)}`))));
      child.stdin.end(`${input}\n`);
    });
  }
}
