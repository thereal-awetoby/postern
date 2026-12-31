import { NEAR } from '../../app/src/lib/hosts.ts';
import { ZEC, type SignedQuote } from '../../app/src/lib/near.ts';
import { Refused } from './quotes.ts';

const MINUTE = 60_000;
/** Enough for everyone who wants to try it, and too few to be worth stealing. */
const MOST = 30;

type Request = Partial<SignedQuote['quoteRequest']>;
type Level = 'basic' | 'advanced';

/** Two swaps to ask about, with addresses from public examples. */
const USDT = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';
const [SOMEONE, SOMEWHERE] = ['0x52908400098527886E0F7030069857D2E4169EE7', 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0'];
const amount = String(25n * 10n ** 18n);
const BOTH_WAYS: Request[] = [
  { swapType: 'EXACT_INPUT', originAsset: USDT, destinationAsset: ZEC, refundTo: SOMEONE, recipient: SOMEWHERE, amount },
  { swapType: 'EXACT_OUTPUT', originAsset: ZEC, destinationAsset: USDT, refundTo: SOMEWHERE, recipient: SOMEONE, amount },
];

/**
 * NEAR gives confidential quotes only to partners, who have a key. In a web page anyone could take it, so
 * it stays here, and the desk passes a question on. It does so only for confidential swaps between ZEC and
 * BNB Chain, sends nothing along that was not asked for, and writes none of it down.
 */
export function partner(key: string, near = NEAR) {
  let sent: number[] = [];
  // NEAR's reference wants the key under the first of these names. Its guide and its SDK use the second.
  let [header, ...others] = [{ 'x-api-key': key.trim() }, { authorization: `Bearer ${key.trim()}` }] as Record<string, string>[];

  const send = async (request: Request): Promise<SignedQuote> => {
    const used = header;
    const response = await fetch(`${near}/v0/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...used },
      body: JSON.stringify({ dry: false, depositType: 'ORIGIN_CHAIN', refundType: 'ORIGIN_CHAIN', recipientType: 'DESTINATION_CHAIN', slippageTolerance: 100, deadline: new Date(Date.now() + 120 * MINUTE).toISOString(), ...request }),
      signal: AbortSignal.timeout(20_000),
    });
    const answer = (await response.json()) as SignedQuote & { message?: string | string[] };
    if (response.status === 401 && used === header && others.length) [header, ...others] = others;
    if (response.status === 401 && used !== header) return send(request);
    if (!response.ok) throw new Error(`NEAR answered ${response.status}, ${answer.message}`);
    return answer;
  };

  return {
    /** The most confidential kind of quote that NEAR gives for both ways. A dry one is only a price. */
    async best(): Promise<Level> {
      const try_ = (confidentiality: Level) => Promise.all(BOTH_WAYS.map((way) => send({ ...way, dry: true, confidentiality }))).then(() => confidentiality);
      return try_('advanced').catch(() => try_('basic'));
    },

    async quote({ swapType, slippageTolerance, originAsset = '', destinationAsset = '', amount, refundTo, recipient, deadline, quoteWaitingTimeMs, referral, confidentiality }: Request) {
      const other = originAsset === ZEC ? destinationAsset : destinationAsset === ZEC ? originAsset : '';
      if (!/^nep141:bnb[.-]/.test(other)) throw new Refused('this desk asks NEAR only about ZEC and tokens on BNB Chain');
      if (confidentiality !== 'basic' && confidentiality !== 'advanced') throw new Refused('confidentiality has to be basic or advanced');
      sent = sent.filter((at) => Date.now() - at < MINUTE);
      if (sent.push(Date.now()) > MOST) throw new Refused('Too many are asking NEAR right now. Try again in a minute.');
      return send({ swapType, slippageTolerance, originAsset, destinationAsset, amount, refundTo, recipient, deadline, quoteWaitingTimeMs, referral, confidentiality });
    },
  };
}
