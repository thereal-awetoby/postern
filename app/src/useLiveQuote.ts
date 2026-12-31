import { useState } from 'react';
import type { Checked } from './lib/proof';

// Addresses from public examples. The quote is only looked at, so nothing is ever sent to them.
const NOBODY = { owner: '0x52908400098527886E0F7030069857D2E4169EE7', zcash: 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0' } as const;

/** Gets a real quote from NEAR and has the contract check it. `quote` is there once it has. */
export function useLiveQuote() {
  const [state, setState] = useState<'asking' | 'failed' | null>(null);
  const [quote, setQuote] = useState<Checked | null>(null);
  const ask = async () => {
    setState('asking');
    setQuote(null);
    try {
      const { checkLiveQuote } = await import('./lib/proof');
      setQuote(await checkLiveQuote(NOBODY.owner, NOBODY.zcash));
      setState(null);
    } catch {
      setState('failed');
    }
  };
  return { state, quote, ask };
}
