// Every service the site asks something. The rules for the browser and the routing report are made from this list.

/** BNB testnet, for everything about the address people know. These two still have its old events. */
export const TEST_NODES = ['https://bsc-testnet-rpc.publicnode.com', 'https://bsc-testnet.rpc.sentio.xyz'];

/** Nodes of someone else. Only these are asked about the owner's other wallets, so nobody sees both. */
export const OTHER_NODES = ['https://bsc-testnet-dataseed.bnbchain.org', 'https://bsc-testnet.drpc.org'];

/** BNB Chain itself, for looking up any address. */
export const LIVE_NODES = ['https://bsc-rpc.publicnode.com', 'https://bsc.rpc.sentio.xyz'];

/** NEAR's quote service. It only knows live networks. */
export const NEAR = 'https://1click.chaindefuser.com';

/** Each of these says from which IP address it was asked. */
export const ECHOES = ['https://api.ipify.org', 'https://icanhazip.com', 'https://checkip.amazonaws.com'];

/** Where Nym's list of gateways comes from. */
export const NYM = 'https://validator.nymtech.net';
