import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getContractAddress, maxUint256, parseAbi, parseEther, type Hex, type PublicClient, type WalletClient } from 'viem';
import { deployment, dollarAbi, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Keys } from './keys.ts';
import type { Sender } from './send.ts';

const run = promisify(execFile);
const compiler = fileURLToPath(new URL('./compile.ts', import.meta.url));
/** A little more than it takes to deploy everything. */
export const DEPLOYING = 9_800_000n;

/**
 * Finds the contracts that take this desk's quotes, or null if there are none yet. The desk's first
 * transaction ever is the one that deploys, so the address is known beforehand.
 */
export async function findContracts(client: PublicClient, keys: Keys): Promise<Deployment | null> {
  const address = getContractAddress({ from: keys.bnb.address, nonce: 0n });
  return (await client.getCode({ address })) ? deployment(client, address) : null;
}

/** Puts them on BNB testnet, in one transaction. */
export async function deployContracts(client: PublicClient, wallet: WalletClient, keys: Keys) {
  if (await client.getTransactionCount({ address: keys.bnb.address })) throw new Error('this desk has sent transactions before, so it can not deploy. Give it a new secret.');
  const { stdout: code } = await run(process.execPath, [...process.execArgv, compiler]);
  const hash = await wallet.deployContract({ account: wallet.account!, chain: wallet.chain, nonce: 0, abi: parseAbi(['constructor(bytes32 deskKey)']), bytecode: code.trim() as Hex, args: [keys.quotesPublic] });
  const { status } = await client.waitForTransactionReceipt({ hash });
  if (status !== 'success') throw new Error(`deploying failed in ${hash}`);
}

/** Sees to it that the desk has test dollars, which anyone can make, and that it can pay them out. */
export async function stock(client: PublicClient, sender: Sender, { network, dollars }: Deployment) {
  for (const { address } of dollars) {
    const token = { address, abi: dollarAbi } as const;
    const [has, allowed] = await Promise.all([
      client.readContract({ ...token, functionName: 'balanceOf', args: [sender.address] }),
      client.readContract({ ...token, functionName: 'allowance', args: [sender.address, network] }),
    ]);
    if (has < parseEther('10000')) await sender.write({ ...token, functionName: 'mint', args: [sender.address, parseEther('100000')] });
    if (allowed < maxUint256 / 2n) await sender.write({ ...token, functionName: 'approve', args: [network, maxUint256] });
  }
}
