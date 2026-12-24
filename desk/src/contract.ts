import { existsSync, readFileSync } from 'node:fs';
import { getContractAddress, isAddress, maxUint256, parseAbi, parseEther, type Hex, type PublicClient, type WalletClient } from 'viem';
import { deployment, dollarAbi, posternAbi, signatureAbi, type Deployment } from '../../app/src/lib/testnet.ts';
import type { Keys } from './keys.ts';
import type { Sender } from './send.ts';

const compiled = new URL('../../contracts/out/TestNetwork.sol/TestNetwork.json', import.meta.url);
/** A little more than it takes to deploy everything. */
export const DEPLOYING = 9_800_000n;

/** Finds the contracts that take this desk's quotes, or null if there are none yet. */
export async function findContracts(client: PublicClient, keys: Keys, known: string): Promise<Deployment | null> {
  // The desk's first transaction ever is the one that deploys, so the address is known beforehand.
  for (const address of [known, getContractAddress({ from: keys.bnb.address, nonce: 0n })]) {
    if (!isAddress(address) || !(await client.getCode({ address }))) continue;
    const at = await deployment(client, address);
    const near = await client.readContract({ address: at.postern, abi: posternAbi, functionName: 'near' });
    const key = await client.readContract({ address: near, abi: signatureAbi, functionName: 'KEY' });
    if (key === keys.quotesPublic) return at;
  }
  return null;
}

/** Puts them on BNB testnet, in one transaction. */
export async function deployContracts(client: PublicClient, wallet: WalletClient, keys: Keys) {
  if (!existsSync(compiled)) throw new Error('the contracts are not compiled. Run forge build in contracts first.');
  if (await client.getTransactionCount({ address: keys.bnb.address })) throw new Error('this desk has sent transactions before, so it can not deploy. Give it a new secret.');
  const { bytecode } = JSON.parse(readFileSync(compiled, 'utf8')) as { bytecode: { object: Hex } };
  const hash = await wallet.deployContract({ account: wallet.account!, chain: wallet.chain, nonce: 0, abi: parseAbi(['constructor(bytes32 deskKey)']), bytecode: bytecode.object, args: [keys.quotesPublic] });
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
