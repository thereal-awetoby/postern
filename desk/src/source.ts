import { readFileSync } from 'node:fs';
import type { Deployment } from '../../app/src/lib/testnet.ts';

export const COMPILER = '0.8.28+commit.7893614a';
const [network, postern, near] = ['src/testnet/TestNetwork.sol', 'src/Postern.sol', 'src/NearSignature.sol'];
const read = (path: string) => readFileSync(new URL(`../../contracts/${path}`, import.meta.url), 'utf8');

/** What the compiler is given: the source, and the settings from contracts/foundry.toml. */
export const input = () => ({
  language: 'Solidity',
  sources: Object.fromEntries([network, postern, near].map((file) => [file, { content: read(file) }])),
  settings: { viaIR: true, optimizer: { enabled: true, runs: 1_000_000 }, evmVersion: 'cancun', outputSelection: { [network]: { TestNetwork: ['evm.bytecode.object'] } } },
});

const SOURCIFY = 'https://sourcify.dev/server/v2';

/**
 * Hands the source to Sourcify, which compiles it, compares it with what is on the chain and passes it
 * on to block explorers. Says how many contracts it did not have yet.
 */
export async function publish({ network: all, postern: door, live, near: signature, dollars }: Deployment, to = SOURCIFY) {
  const contracts = [
    [all, `${network}:TestNetwork`],
    [door, `${postern}:Postern`],
    [live, `${postern}:Postern`],
    [signature, `${near}:NearSignature`],
    ...dollars.map(({ address }) => [address, `${network}:TestDollar`]),
  ];
  let given = 0;
  for (const [address, contractIdentifier] of contracts) {
    if ((await fetch(`${to}/contract/97/${address}`)).ok) continue;
    const body = JSON.stringify({ stdJsonInput: input(), compilerVersion: COMPILER, contractIdentifier });
    const answer = await fetch(`${to}/verify/97/${address}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    if (!answer.ok) throw new Error(`Sourcify answered ${answer.status} for ${address}`);
    given++;
  }
  return given;
}
