import { readFileSync } from 'node:fs';

// Prints the code of TestNetwork, compiled the way contracts/foundry.toml says, to the same bytes.
// The compiler takes 300 MB and is needed once, so it runs in a process of its own. It has no types.
const { default: solc } = await import('solc' as string);
const [file, name] = ['src/testnet/TestNetwork.sol', 'TestNetwork'];
const read = (path: string) => readFileSync(new URL(`../../contracts/${path}`, import.meta.url), 'utf8');
const settings = { viaIR: true, optimizer: { enabled: true, runs: 1_000_000 }, evmVersion: 'cancun', outputSelection: { [file]: { [name]: ['evm.bytecode.object'] } } };
const input = { language: 'Solidity', sources: { [file]: { content: read(file) } }, settings };
const { contracts, errors } = JSON.parse(solc.compile(JSON.stringify(input), { import: (path: string) => ({ contents: read(path) }) }));
if (!contracts?.[file]) throw new Error(errors[0].formattedMessage);
console.log(`0x${contracts[file][name].evm.bytecode.object}`);
