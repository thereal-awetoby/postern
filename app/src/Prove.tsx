import { useMemo, useState } from 'react';
import type { Hex } from 'viem';
import type { Book, Wallet } from './book';
import { Badge, Row } from './Controls';
import { Icon } from './Icon';
import { dollars, short, when } from './money';
import { claimFor, covered, madeAt, write, type Claim, type Proof } from './proof';
import { Token } from './Token';

const cash = (usd: number) => `$${dollars(usd)}`;
const span = (times: number[]) => [...new Set([Math.min(...times), Math.max(...times)].map((at) => when(at)))].join(' to ');

/** What one signature is for, and whether it is there. */
const signatures = [
  { by: 'known', note: 'The address people pay' },
  { by: 'wallet', note: 'Not needed, but it settles any doubt' },
] as const;
type By = (typeof signatures)[number]['by'];

/** Shows one reader where the money in a wallet came from, and nothing else. */
export function Prove({ book, wallet, onSign }: { book: Book; wallet: Wallet; onSign: (claim: Claim, by: By) => Promise<Hex | null> }) {
  const [reader, setReader] = useState('');
  const [made] = useState(Date.now);
  const [signed, setSigned] = useState<Proof['signed']>({});
  const [busy, setBusy] = useState<By | null>(null);
  const [copied, setCopied] = useState(false);
  const claim = useMemo(() => claimFor(book, wallet, reader.trim(), made), [book, wallet, reader, made]);
  const { ins, outs } = claim;
  const text = () => write({ ...claim, signed });

  const sign = async (by: By) => {
    setBusy(by);
    const signature = await onSign(claim, by);
    setBusy(null);
    if (signature) setSigned((s) => ({ ...s, [by]: signature }));
  };
  const save = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text()], { type: 'application/json' }));
    link.download = `postern-proof-${claim.reader.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };

  return (
    <>
      <div className="card paste">
        <div className="field">
          <input
            aria-label="Who is it for?"
            placeholder="Who is it for? Your bank, say"
            value={reader}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => {
              // The name is part of what gets signed.
              setReader(e.target.value);
              setSigned({});
            }}
          />
        </div>
      </div>
      <ul className="card list" aria-label="What it shows">
        <li>
          <Row picture={<Token name={ins.at(-1)?.token === 'USDC' ? 'USDC' : 'USDT'} mark="BNB" />} title={`${cash(ins.reduce((n, m) => n + m.usd, 0))} went into Zcash`} note={`From ${short(claim.known)}`} end={<small>{ins.length > 0 && span(ins.map((m) => m.at))}</small>} />
        </li>
        <li>
          <Row picture={<Token name={wallet.holds} mark="BNB" />} title={`${cash(outs.reduce((n, o) => n + Number(o.quote.quote.amountOutFormatted), 0))} came back`} note={`To ${wallet.name}, ${short(claim.wallet)}`} end={<small>{span(outs.map(madeAt))}</small>} />
        </li>
      </ul>
      {!covered(claim) && (
        <p className="card warning" role="status">
          <Icon name="alert" />
          <span>More came back than went in before it, so part of your ZEC came from somewhere else. The reader will see that too.</span>
        </p>
      )}
      <ul className="card list" aria-label="Signatures">
        {signatures.map(({ by, note }) => (
          <li key={by}>
            <Row
              picture={<Badge name="signature" />}
              title={by === 'known' ? short(claim.known) : `${wallet.name}, ${short(claim.wallet)}`}
              note={note}
              end={
                signed[by] ? (
                  <i className="tick">
                    <Icon name="check" />
                  </i>
                ) : (
                  <button className={`small-button ${by === 'known' ? 'gold' : ''}`} disabled={!claim.reader || !!busy} onClick={() => sign(by)}>
                    {busy === by ? 'Say yes there' : 'Sign'}
                  </button>
                )
              }
            />
          </li>
        ))}
      </ul>
      {signed.known && (
        <div className="keep">
          <button className="button gold" onClick={save}>
            Save the file
          </button>
          <button className="button glass" onClick={() => navigator.clipboard.writeText(text()).then(() => setCopied(true))}>
            {copied ? 'Copied' : 'Copy it'}
          </button>
        </div>
      )}
      <p className="hint">
        Your balance, your other wallets and your other payments are not in it. Whoever has it can see that both of these addresses are yours.
        <a className="small-button" href="proof.html" target="_blank">
          How they check it
        </a>
      </p>
    </>
  );
}
