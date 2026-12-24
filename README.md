# Postern

Postern lets a BNB Chain address that people already know keep receiving money without keeping it. The money is swapped into shielded ZEC in the owner's own Zcash wallet. From there it can come back to new BNB Chain wallets with no direct link on chain to the old one.

- `contracts`: the contract that empties the known address
- `app`: the site
- `desk`: stands in for NEAR's swap service on the test networks, and moves what lands at open doors

The site shows sample money for now. "Look up an address" is live: it reads any address from BNB Chain and shows what strangers can see. The payout rules and the address checks are the real ones.

## How a move works

1. The owner opens a door with one shielded Zcash address, a limit on what a swap may cost, and a daily cap on tokens.
2. NEAR Intents signs a quote: send 25 USDT to this deposit address, and that Zcash address receives the ZEC.
3. The quote is handed to the contract. The contract writes the quote out again from its own values, checks NEAR's signature on it, checks the owner's rule, and sends the tokens to that deposit address.

Whoever hands in the quote cannot change where the money goes. USDT and USDC that arrive later can follow without another signature, because the owner approved the contract once. BNB cannot be approved that way, so the owner sends it in one tap.

Every event names the block of the owner's event before it. The site starts from the latest one and reads back from there, so a public node is enough and no server has to keep an index.

## Where the money can go

The door leads into one private balance: shielded ZEC in a wallet only the owner holds. From there each payout goes to whichever BNB wallet the owner picks, and the owner approves it. To use another Zcash wallet, the owner opens the door again with its address.

## What the contract refuses

- a quote NEAR did not sign, or one that changed after signing
- a quote for another Zcash address, or one that refunds anyone but the owner
- a Zcash address that is not a unified address
- a quote that is old, about to close, or already used
- a swap that costs more than the owner allowed
- more tokens in a day than the owner allowed
- a wallet on the sanctions list
- anyone but the owner and the keeper the owner picked

## What the site looks after

- The owner signs the whole Zcash address and not a hash of it, so the wallet can show it and a tampered site cannot slip in its own unseen.
- A unified Zcash address can have a public address bundled in with it. The site writes it again with only the shielded part, and refuses it if there is no shielded part NEAR pays.
- Payouts are cut into round parts at uneven times. An odd remainder under $10 stays behind.
- Parts for one wallet keep an hour away from parts for another.
- The site says so when a payout is close to a payment that came in, and refuses to send anything back to the known address.

## Limits

- There is no admin. The token list, the sanctions list and NEAR's signing key are fixed when the contract is deployed. If NEAR changes its key, moves stop and a new deployment is needed.
- A stolen NEAR key could take the daily cap from an open door each UTC day until its owner closes it.
- NEAR sees the addresses and amounts of every quote it signs, and it can refuse one.
- The door's Zcash address is public. It should not be used for another door or as a refund address.
- Listed tokens other than BNB must be dollar stablecoins with 18 decimals, because one daily cap covers them all.

## Run the site

You need Node 22.18 or newer.

```
npm install
npm run dev
```

## Run it on the test networks

NEAR Intents has no test network, so two things stand in there:

- `TestNetwork.sol` deploys the same contract with test USDT and USDC that anyone can make. Next to it is a second copy with the settings of BNB Chain. Hand that one a quote from NEAR's live service and it accepts NEAR's signature, then stops at the transfer, because the real dollars are not on this network.
- `desk` answers with quotes in NEAR's format, signed with a key of its own. It also gives visitors test money and moves what lands at open doors.

Make the desk's keys. This prints two public values and keeps the secret in `desk/.env`, which git leaves out:

```
npm run keys -w desk
```

Deploy with [Foundry](https://getfoundry.sh), from any wallet with 0.01 test BNB. The command asks for its private key and does not store it. The last value is the key the desk signs quotes with:

```
cd contracts
forge create src/testnet/TestNetwork.sol:TestNetwork --rpc-url https://bsc-testnet-rpc.publicnode.com --legacy --interactive --broadcast --constructor-args 0x...
```

Put the address it prints in `app/src/network.json`, send the desk's own address 0.02 test BNB, and start the desk:

```
npm run desk
```

## Run the tests

```
cd contracts && forge test
npm test
```

The contract tests check a signature NEAR published for its own SDK, compare the signed text with the output of that SDK, and compare random signatures with Foundry's. The site's tests use address vectors published by Zcash. The desk's tests start a private chain with Foundry, deploy everything on it, and pay an open door.

## License

MIT. The typeface is Overused Grotesk, under the SIL Open Font License in `app/src/fonts/OFL.txt`. The token logos in `app/src/tokens` come from `cryptocurrency-icons`, under CC0.
