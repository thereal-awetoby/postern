import type { Part } from './plan';

export interface Payment {
  id: number;
  usd: number;
  token: 'USDT' | 'USDC';
  from: string;
  at: number;
  /** when it went through the door */
  gone?: number;
}

export interface Wallet {
  id: string;
  name: string;
  address: string;
  usd: number;
  /** the token it keeps its dollars in */
  holds: 'USDT' | 'USDC';
  /** on its way here, not arrived yet */
  coming: Part[];
  /** why a payment here would tie the two sides together */
  linked?: string;
}

export interface Book {
  address: string;
  outside: number;
  balance: number;
  payments: Payment[];
  wallets: Wallet[];
  /** where new money ends up: 'stay', or the id of a wallet */
  route: string;
  /** in the private balance, meant for that wallet, and waiting for the owner's yes */
  waiting: number;
  door: {
    open: boolean;
    perDay: number;
    /** gone through today */
    used: number;
    cost: number;
    auto: boolean;
    /** the Zcash address behind it */
    to: string;
  };
}

export const ZEC_PRICE = 695;
const day = 864e5;
const now = Date.now();

export const sample: Book = {
  address: '0x52908400098527886E0F7030069857D2E4169EE7',
  outside: 0,
  balance: 1860.5,
  payments: [
    { id: 3, usd: 1450, token: 'USDT', from: '0x91C2A7F04e5B6D3C8f9017ab2C44d8E6750103aF', at: now - 2.2 * day, gone: now - 2.19 * day },
    { id: 2, usd: 318.4, token: 'USDC', from: '0x3Be07d51c9A2F86407cE1d9B5A60F2D47C81e09D', at: now - 5.1 * day, gone: now - 5.09 * day },
    { id: 1, usd: 60, token: 'USDT', from: '0xA40f9B7718DE25c06A3B8F1E4c9D27056fb8c132', at: now - 9.4 * day, gone: now - 9.39 * day },
  ],
  wallets: [
    { id: 'savings', name: 'Savings', address: '0x9C04E17Ba62d5F3308CD91e47aB0f86C25D341Fa', usd: 1200, holds: 'USDT', coming: [] },
    { id: 'rent', name: 'Rent', address: '0x1F77bc4e09A8d25376f1c0e94d6b3a8157C9e210', usd: 300, holds: 'USDC', coming: [] },
    { id: 'exchange', name: 'Exchange', address: '0x7AD3508EC61F94b27D0A5cE83b19f246D07c58B6', usd: 0, holds: 'USDT', coming: [], linked: 'Your old address has paid this one. Sending here ties the two together.' },
  ],
  route: 'stay',
  waiting: 0,
  door: { open: false, perDay: 2000, used: 0, cost: 3, auto: true, to: 'u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0' },
};

export const total = (parts: Part[]) => parts.reduce((sum, p) => sum + p.usd, 0);

/** A payment that would go over the daily limit waits for the next day. */
export const overLimit = (b: Book, p: Payment) => b.door.used + p.usd > b.door.perDay;

export const payers = ['0x91C2A7F04e5B6D3C8f9017ab2C44d8E6750103aF', '0xE58D16BA90C7f2430dE4b8a17F5c639d02EB74C1', '0x3Be07d51c9A2F86407cE1d9B5A60F2D47C81e09D'];
