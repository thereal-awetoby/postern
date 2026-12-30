import { FLAT, most, plan, SHARE } from '../plan';

interface Payout {
  usd: number;
  at: number;
  ours?: boolean;
}

const WENT_IN = 1450;
/** What came out of the swap, and the most of it that the app sends back. */
const ARRIVED = WENT_IN * (1 - SHARE) - FLAT;
const BACK = most(ARRIVED, 24);
const MONDAY = Date.UTC(2026, 11, 28, 14, 2);
const HOUR = 36e5;

/** What other people were paid that day. Made up, in the amounts people send. */
const others: Payout[] = (
  [
    [0.8, 200],
    [2.6, 50],
    [4.1, 1000],
    [5.9, 400],
    [7.2, 120],
    [9.7, 600],
    [12.3, 80],
    [14.8, 350],
    [16.5, 500],
    [18.9, 100],
    [20.7, 900],
    [23.1, 50],
  ] as const
).map(([hours, usd]) => ({ usd, at: MONDAY + hours * HOUR }));

const time = (at: number) => {
  const d = new Date(at);
  return `${d.getUTCDate() === 28 ? 'Mon' : 'Tue'} ${d.toISOString().slice(11, 16)}`;
};
/** How many ways there are to pick `k` of these. Those that fit come close to what was left after the fees. */
function ways(amounts: number[], k: number, sum = 0): { all: number; fit: number } {
  if (!k) return { all: 1, fit: Number(sum <= ARRIVED && sum > ARRIVED - 25) };
  const next = amounts.map((usd, i) => ways(amounts.slice(i + 1), k - 1, sum + usd));
  return { all: next.reduce((n, w) => n + w.all, 0), fit: next.reduce((n, w) => n + w.fit, 0) };
}
const FOUND = ['None of those is right', 'You found one of the four', 'You found two of the four', 'You found three of the four', 'You found all four'];

/** Lets people look for one person's money among everyone's payouts. */
export function find(section: HTMLElement) {
  const list = section.querySelector('.payouts')!;
  const verdict = section.querySelector('.verdict')!;
  const [show, straight] = section.querySelectorAll<HTMLButtonElement>('.again button');
  const parts: Payout[] = plan(BACK, 24, [], MONDAY).map((p) => ({ usd: p.usd, at: p.at, ours: true }));

  /** With Postern, or with a swap there and back that nobody took care of. */
  function deal(careful: boolean) {
    const ours = careful ? parts : [{ usd: 1442.6, at: MONDAY + 9 * 60_000, ours: true }];
    const all = [...others, ...ours].sort((a, b) => a.at - b.at);
    const picked = new Set<HTMLButtonElement>();
    list.toggleAttribute('data-told', false);
    list.replaceChildren(
      ...all.map(({ usd, at, ours }) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        const amount = document.createElement('b');
        const when = document.createElement('span');
        amount.textContent = `$${usd.toLocaleString('en-US', { minimumFractionDigits: usd % 1 ? 2 : 0 })}`;
        when.textContent = time(at);
        button.append(amount, when);
        button.ariaPressed = 'false';
        if (ours) button.dataset.ours = '';
        button.onclick = () => {
          if (list.hasAttribute('data-told')) return;
          if (!picked.delete(button) && picked.size < parts.length) picked.add(button);
          button.ariaPressed = String(picked.has(button));
          show.disabled = picked.size < parts.length;
          verdict.textContent = picked.size && show.disabled ? `${parts.length - picked.size} more to pick.` : '';
        };
        item.append(button);
        return item;
      }),
    );
    show.disabled = careful;
    show.textContent = careful ? 'Show me' : 'Try again';
    show.onclick = careful ? tell : () => deal(true);
    straight.hidden = !careful;
    verdict.textContent = '';
    if (!careful) {
      list.toggleAttribute('data-told', true);
      verdict.textContent = '$1,442.60, nine minutes later. That is 1,450 less the fee, so there is nothing to guess.';
    }

    function tell() {
      list.toggleAttribute('data-told', true);
      const found = [...picked].filter((b) => 'ours' in b.dataset).length;
      const { all: count, fit } = ways(all.map((p) => p.usd), parts.length);
      verdict.textContent = `${FOUND[found]}. There are ${count.toLocaleString('en-US')} ways to pick four out of ${all.length}. ${fit} of them come to what the fees left of 1,450, and nothing on the chain says which one it was.`;
      show.textContent = 'Try again';
      show.onclick = () => deal(true);
    }
  }
  straight.onclick = () => deal(false);
  deal(true);
}
