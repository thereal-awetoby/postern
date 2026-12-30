import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge, Row } from './Controls';
import { Icon } from './Icon';
import { useRoads } from './lib/roads';
import { allStopped, asText, different, flows, jobs, run, type Report } from './lib/report';
import { Mark } from './Outside';
import './styles.css';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const speed = (ms: number | null) => (ms === null ? 'Not allowed' : Number.isNaN(ms) ? 'No answer' : seconds(ms));

/** One part of the report. `good` is what came out, once the test is there. */
const Part = ({ title, note, good, children }: { title: string; note: string; good?: boolean; children: ReactNode }) => (
  <section>
    <h2>
      {title}
      {good !== undefined && <b data-good={good}>{good ? 'Passed' : 'Failed'}</b>}
    </h2>
    <p>{note}</p>
    <ul className="card list">{children}</ul>
  </section>
);

function Routing() {
  const [report, setReport] = useState<Partial<Report>>({});
  const [state, setState] = useState<'ready' | 'running' | 'done' | 'failed'>('ready');
  const [copied, setCopied] = useState(false);
  const { known, apart } = useRoads();
  const { setup, echo, seen, exits, around, times } = report;
  const whole = state === 'done' ? (report as Report) : null;

  const start = async () => {
    setState('running');
    setReport({});
    try {
      await run((part) => setReport((r) => ({ ...r, ...part })));
      setState('done');
    } catch {
      setState('failed');
    }
  };
  const doing = !setup
    ? `Opening route ${known.state === 'open' && apart.state !== 'closed' ? 2 : 1} through Nym`
    : !seen
      ? 'Asking who they see'
      : !around
        ? 'Trying to go around Nym'
        : `Timing ${(times?.length ?? 0) + 1} of ${jobs.length}`;

  return (
    <main className="report">
      <header>
        <svg className="tile" viewBox="0 0 42 42" aria-hidden="true">
          <Mark />
        </svg>
        <strong>Postern</strong>
        <a className="round" href="app.html" aria-label="Back to Postern">
          <Icon name="close" />
        </a>
      </header>
      <h1>Routing report</h1>
      <p>Where every request of this site goes, and a test that it goes there through Nym. The test runs in your own browser and takes about two minutes.</p>
      <div className="report-run">
        <button className="button gold" disabled={state === 'running'} onClick={start}>
          {state === 'running' ? doing : state === 'ready' ? 'Run the test' : 'Run it again'}
        </button>
        {whole && (
          <button className="button" onClick={() => navigator.clipboard.writeText(asText(whole)).then(() => setCopied(true))}>
            {copied ? 'Copied' : 'Copy it as text'}
          </button>
        )}
      </div>
      {state === 'failed' && <p role="alert">Nym could not be reached from here, so the site would send nothing. A network can block it. Try another one.</p>}

      {seen && (
        <Part
          title="Who they see"
          note={`${echo} was asked three times which IP address the question came from.${exits ? ' The first two belong to exit gateways in Nym’s own list.' : ''}`}
          good={different({ seen })}
        >
          {['Route 1, for your known address', 'Route 2, for your other wallets', 'Without Nym'].map((name, i) => (
            <li key={name}>
              <Row picture={<Badge name={i < 2 ? 'mix' : 'eye'} />} title={name} note={i < 2 ? `Open after ${seconds(setup![i])}` : 'Your own address. It is not in the copied text.'} end={<b>{seen[i] || 'No answer'}</b>} />
            </li>
          ))}
        </Part>
      )}
      {around && (
        <Part title="Going around Nym" note="The real page was loaded in a hidden frame, and everything was tried from there without Nym." good={allStopped({ around })}>
          {around.map(({ how, to, stopped }) => (
            <li key={how}>
              <Row picture={<Badge name={stopped ? 'shield' : 'alert'} />} title={how[0].toUpperCase() + how.slice(1)} note={to.length > 1 ? `To all ${to.length} services` : `To ${to[0]}`} end={<b>{stopped ? 'Blocked' : 'Went through'}</b>} />
            </li>
          ))}
        </Part>
      )}
      {times && (
        <Part title="What it costs in time" note="The first request to a service through Nym, and the middle one of the three after it.">
          {times.map((t) => (
            <li key={t.what}>
              <Row picture={<Badge name="history" />} title={t.what} note={`${t.way}. First ${speed(t.first)}, direct ${t.direct === null ? 'not allowed from a page' : speed(t.direct)}`} end={<b>{speed(t.later)}</b>} />
            </li>
          ))}
        </Part>
      )}
      <Part title="Every request" note="Route 1 and route 2 go in and out of Nym at different places, so nobody sees one address asking about both sides.">
        {flows.map((f) => (
          <li key={f.what}>
            <Row picture={<Badge name={f.way === 'Direct' ? 'right' : 'mix'} />} title={f.what} note={f.why ? `To ${f.to}. ${f.why}` : `To ${f.to}`} end={<b>{f.way}</b>} />
          </li>
        ))}
      </Part>
      {whole && (
        <details>
          <summary>The report as text</summary>
          <pre>{asText(whole)}</pre>
        </details>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Routing />);
