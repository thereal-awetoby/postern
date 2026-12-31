import { input } from './source.ts';

// Prints the code of TestNetwork, the same bytes that Foundry makes. The compiler takes 300 MB and is
// needed once, so it runs in a process of its own. It has no types.
const { default: solc } = await import('solc' as string);
const { contracts, errors } = JSON.parse(solc.compile(JSON.stringify(input())));
const found = contracts?.['src/testnet/TestNetwork.sol'];
if (!found) throw new Error(errors[0].formattedMessage);
console.log(`0x${found.TestNetwork.evm.bytecode.object}`);
