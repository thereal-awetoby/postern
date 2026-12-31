import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bytesToHex, formatUnits } from 'viem';

interface Setup {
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

/** Who the money in the desk's wallet belongs to: the desk itself, or its wallet that makes a trip every day. */
export type Account = 'desk' | 'walker';

/** The desk's own shielded wallet. */
export class Zcash {
  private readonly setup: Setup;
  /** the command line wallet of the Zcash developers */
  private tool = '';
  private last: Promise<unknown> = Promise.resolve();
  /** an address of this wallet with nothing but its shielded part */
  address = '';

  constructor(setup: Setup) {
    this.setup = setup;
  }

  /** Makes the wallet from its words if its files are not there, and reads the chain up to now. */
  async start(tool: string) {
    this.tool = tool;
    const { dir, words, birthday, network = ['-n', 'test'] } = this.setup;
    if (!existsSync(join(dir, 'keys.toml'))) {
      await this.run(['restore-mnemonic', '--name', 'desk', '-i', this.identity, '--birthday', String(birthday), ...network, ...this.at], words).catch((error) => {
        // Half a wallet would be taken for a whole one next time.
        rmSync(dir, { recursive: true, force: true });
        throw error;
      });
    }
    if (!this.id('walker')) await this.run(['generate-account', '--name', 'walker', '-i', this.identity, ...this.at]);
    await this.sync();
    this.address = await this.fresh();
  }

  /** An address that was never used before. */
  async fresh(of: Account = 'desk') {
    const said = await this.run(['generate-address', this.id(of)!, '--pool', 'orchard']);
    return /Address: (\S+)/.exec(said)![1];
  }

  /** Reads what is new on the chain, memos included. */
  async sync() {
    await this.run(['sync', '--enhance', ...this.at]);
  }

  /**
   * Pays shielded addresses in one transaction, and returns its id. On a small server a proof takes
   * two minutes, and it takes hardly more for several people than for one.
   */
  async send(payments: Payment[], from: Account = 'desk') {
    const [{ to, zatoshis, memo }] = payments;
    const what =
      payments.length === 1
        ? ['send', this.id(from)!, '--address', to, '--value', String(zatoshis), '--memo', memo, '--min-confirmations', '1']
        : ['pay', this.id(from)!, '--payment-uri', request(payments), '--disable-confirmation'];
    // Change is split up, so the next payment does not have to wait for this one to be mined.
    const said = await this.run([...what, '-i', this.identity, '--target-note-count', '8', '--min-split-output-value', '2000000', ...this.at]);
    const txid = said.trim().split('\n').at(-1)!;
    if (!/^[0-9a-f]{64}$/.test(txid)) throw new Error('the Zcash wallet gave no transaction id');
    return txid;
  }

  /** What the desk has paid others. A payment that never got into a block runs out after an hour, and is left out then. */
  sent() {
    return this.notes('from_account_uuid = desk.uuid AND is_change = 0 AND NOT IFNULL(expired_unmined, 0)');
  }

  /** What others have paid the desk, once it is in a block. */
  received() {
    return this.notes('to_account_uuid = desk.uuid AND from_account_uuid IS NOT desk.uuid').filter((n) => n.mined);
  }

  /** What an account has, in zatoshis, and how much of it can be spent right now. The rest is not in a block yet. */
  async balance(of: Account = 'desk') {
    const has = JSON.parse(await this.run(['balance', this.id(of)!, '--json', '--min-confirmations', '1'])) as Record<string, number>;
    return { total: has.total, spendable: has.ironwood_spendable + has.orchard_spendable };
  }

  /** The last block it has read. */
  height() {
    return this.look<{ height: number }>('SELECT MAX(height) AS height FROM blocks')[0].height;
  }

  private notes(where: string): Note[] {
    // An account shows up once for every transaction it had a part in.
    const from = `v_tx_outputs JOIN accounts desk ON desk.name = 'desk' JOIN v_transactions t ON t.txid = v_tx_outputs.txid AND t.account_uuid = desk.uuid`;
    const rows = this.look<Row>(`SELECT v_tx_outputs.txid, value, memo, tx_mined_height IS NOT NULL AS mined FROM ${from} WHERE ${where}`);
    return rows.map(({ txid, value, memo, mined }): Note => {
      const text = new TextDecoder().decode(memo ?? undefined).replace(/\0+$/, '');
      return { txid: bytesToHex(txid.toReversed()).slice(2), zatoshis: value, memo: text, mined: !!mined };
    });
  }

  /** The number the tool knows an account by, if there is one. */
  private id(name: Account) {
    const [found] = this.look<{ uuid: Uint8Array }>(`SELECT uuid FROM accounts WHERE name = '${name}'`);
    return found && bytesToHex(found.uuid).slice(2).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
  }

  private look<T>(query: string) {
    // The tool may be writing to it right now. That takes a moment, so this waits for it.
    const db = new DatabaseSync(join(this.setup.dir, 'data.sqlite'), { readOnly: true, timeout: 5_000 });
    try {
      return db.prepare(query).all() as unknown as T[];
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
    return new Promise<string>((done, failed) => {
      const child = spawn(this.tool, ['wallet', '-w', this.setup.dir, ...args]);
      // Proofs are heavy. On a small server the desk has to keep answering meanwhile.
      if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_LOW);
      let [out, err] = ['', ''];
      child.stdout.on('data', (part) => (out += part));
      child.stderr.on('data', (part) => (err += part));
      child.on('error', failed);
      child.on('close', (code) => (code === 0 ? done(out) : failed(new Error(`${args[0]}: ${err.trim().split('\n').at(-1)}`))));
      // A tool that stops before it has read this says why when it closes.
      child.stdin.on('error', () => {});
      child.stdin.end(`${input}\n`);
    });
  }
}
