# Postern

![A small door in a wall stands open, and a payment of 340 USDT is on its way in](app/public/card.jpg)

Postern lets a BNB Chain address that people already know keep receiving money without keeping it. The money is swapped into shielded ZEC in the owner's own Zcash wallet. From there it can come back to new BNB Chain wallets with no direct link on chain to the old one.

It runs on the BNB and Zcash test networks at **[postern.asgaya.org](https://postern.asgaya.org)**.

- `contracts`: the contract that empties the known address
- `app`: the site. `index.html` is the landing page, `app.html` the app.
- `desk`: stands in for NEAR's swap service on the test networks, moves what lands at open doors, and makes a whole trip of its own every day

## What is real today

| | |
|---|---|
| The contract | It runs on BNB testnet. A second copy there has the settings of BNB Chain and accepts quotes from NEAR's live service. |
| Shielded ZEC | Real transactions on Zcash testnet, to and from the owner's own wallet. |
| Nym | The real network, on both routes. |
| NEAR Intents | Real confidential quotes from the live service, both ways. [Anyone can get one](https://postern.asgaya.org/quote.html) and watch the contract check it. NEAR has no test network, so on the test networks our own server makes the swaps. |

On BNB Chain itself the contract is not deployed yet.

## On the public test networks

| On BNB testnet | |
|---|---|
| The contract that empties the known address | [`0x33B568fB275543d1bf792113E83542A8C69a3B55`](https://testnet.bscscan.com/address/0x33B568fB275543d1bf792113E83542A8C69a3B55) |
| The same with the settings of BNB Chain | [`0x5211b420c917342a03295597ede6E279156bf662`](https://testnet.bscscan.com/address/0x5211b420c917342a03295597ede6E279156bf662) |
| The check of NEAR's signatures | [`0xA8b60284D2cccC4Ab2B040902B3FBcA25B47Fa66`](https://testnet.bscscan.com/address/0xA8b60284D2cccC4Ab2B040902B3FBcA25B47Fa66) |
| Test USDT | [`0xd1fEeAF62d92A616b49219E29AD33B71bB6Efcdb`](https://testnet.bscscan.com/address/0xd1fEeAF62d92A616b49219E29AD33B71bB6Efcdb) |
| Test USDC | [`0xb64E6830231AA04dca7101827530930561F718A9`](https://testnet.bscscan.com/address/0xb64E6830231AA04dca7101827530930561F718A9) |
| The one that deployed them all | [`0x3FdE0DC70104FAfff5587D6E9C15763A3C26743e`](https://testnet.bscscan.com/address/0x3FdE0DC70104FAfff5587D6E9C15763A3C26743e) |

The first trip there was made by the desk's own test wallet on 31 December 2026, and took just under eight minutes:

1. [15 USDT leave the known address](https://testnet.bscscan.com/tx/0xc2dd5cbe0e76df77f01070e9fec7c912272f1dd01803c7ece72781b199a840ef)
2. [0.01392222 ZEC arrive in the owner's Zcash wallet](https://testnet.zcashexplorer.app/transactions/675221528c74cdc71bd4c576eca9998e74676ca1d0cfa6462fe1981b596dc139)
3. [0.00951831 ZEC go back](https://testnet.zcashexplorer.app/transactions/02d3f7a5f4ed6ffef5ea2cb6d002379c783aa8d1d9558a401123dbde3a00eb4e)
4. [10 USDT arrive in a wallet that was never used before](https://testnet.bscscan.com/tx/0xb514fe8ba625be8f266208f4c62120e378dbae116623f0dd05c1aba976f65bbd)

Zcash shows neither the amounts nor the addresses of the two in the middle. Every day there is a new trip, and [the site checks its proof](https://postern.asgaya.org/proof.html?ours) in your browser.

## How money goes in

1. The owner opens a door with one shielded Zcash address, a limit on what a swap may cost, and a daily cap on tokens.
2. NEAR Intents signs a quote for a confidential swap: send 25 USDT to this deposit address, and that Zcash address receives the ZEC.
3. The quote is handed to the contract. The contract writes the quote out again from its own values, checks NEAR's signature on it, checks the owner's rule, and sends the tokens to that deposit address.

Whoever hands in the quote cannot change where the money goes. USDT and USDC that arrive later can follow without another signature, because the owner approved the contract once. BNB cannot be approved that way, so the owner sends it in one tap.

Every event names the block of the owner's event before it. The site starts from the latest one and reads back from there, so a public node is enough and no server has to keep an index. After some time such a node no longer looks for events in an old block, but it still has the block itself. Then the site takes the events from the block's transactions.

## How money comes back

The door leads into one private balance: shielded ZEC in a wallet only the owner holds. From there each payout goes to whichever BNB Chain wallet the owner picks.

1. The site asks for a confidential quote for an exact amount: 10 USDT for this wallet.
2. It checks that the quote is the one it asked for, and asks the contract whether the signature is good.
3. The owner sends the ZEC from their Zcash wallet, with the quote's memo.
4. The 10 USDT arrive in the new wallet, with a little BNB for gas if it has none.

To use another Zcash wallet, the owner opens the door again with its address.

## Confidential swaps

NEAR lists every ordinary swap for anyone to read: how much, when, which wallet it paid and where a refund would go. Postern asks for confidential swaps, on the way in and on the way back. Those settle on a private chain of NEAR's and are not on the list.

On the way in there is little to hide. The contract checks the quote on BNB Chain, so the amount and the door's Zcash address are in that transaction. On the way back it matters. With an ordinary swap the list would say which wallet got how many dollars for ZEC, and when. With a confidential one anyone can still see dollars reach a wallet, and ZEC reach an address of NEAR's, but not that these two are one swap.

NEAR's documentation warns that such a pair can often be put together again, because its two halves are close in time and value. Whoever does that here finds shielded ZEC behind them, and that is where the trail stops. The two ends that matter, the known address and the new wallet, are never in the same swap. Between them is a balance in the owner's own Zcash wallet, for as long as the owner likes, and it comes back in other amounts at other times.

What this adds can be counted, because both sides are public. These are the numbers of the afternoon of 31 December 2026, up to 17:18 UTC:

| Someone looks for the money that came back | after an ordinary swap | after a confidential one |
|---|---|---|
| where | [NEAR's list](https://explorer.near-intents.org/?fromChainId=zec&toChainId=bsc), from Zcash to BNB Chain | everything that [NEAR's contract](https://bscscan.com/address/0x073c8a225c8cf9d3f9157f5c1a1dbe02407f5720) pays out on BNB Chain |
| how many | 18 swaps in two and a half hours, 7 an hour | 240 payments of USDT or USDC in 75 minutes, 190 an hour |
| what each one says | the wallet, the amount, the time, and that it was ZEC | the wallet, the amount and the time |

No two of the 18 were within 3% of each other in the same token, so the size alone leads to one line. Of the 240, two were within 1.5% of $600. So size and time still narrow it down. That is why the site warns about an amount that fits what came in, and can wait up to three days before it sends.

NEAR gives confidential quotes only to partners, who have a key, and signs them the same way as ordinary ones, so the contract takes them as it is. A key in a web page would be anyone's. So the desk keeps it and passes the question on, and it does that for nothing but confidential swaps between ZEC and BNB Chain. On [postern.asgaya.org/quote.html](https://postern.asgaya.org/quote.html) anyone can get such a quote from NEAR's live service and have the contract on BNB testnet check who signed it. It takes no wallet. "Try NEAR", in the rules of an open door, does the same.

The first two came on 31 December 2026, both of the most confidential kind, `advanced`:

| | Goes in | Comes out | NEAR's deposit address |
|---|---|---|---|
| Way in | 25 USDT on BNB Chain | 0.0241396 ZEC at a shielded address | `0xBc32eb5b633131CE6e3d4691080c6adB4b3Dc94c` |
| Way back | 0.02492722 ZEC | 25 USDT on BNB Chain | `t1es5prdtxLUUHT8FQYMMRnZaRjzjTCvUDu` |

The contract on BNB testnet found NEAR's signature under the first one good, and bad once a digit was changed. Nobody paid either of them. Both are in the tests, where the contract moves test dollars into the first.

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
- The site says so when a payout is close to a payment that came in, and when the wallet it goes to has paid the known address or was used before.
- It refuses to send anything back to the known address.
- NEAR itself sees where a refund would go. So a payout never takes the Zcash address of the door, nor one that another wallet's payouts have used. The site asks for a fresh one, which Noir Wallet makes in its settings. The balance stays the same.
- NEAR also sees which site asked for a swap. The site gives its name on the way in, and leaves it out on the way back.
- If one of the owner's private wallets is on top in the wallet app, the site does not take it for the known address and ask about both in one place.

## Showing one person where money came from

A bank may ask where the money in a new wallet came from. "Prove where it came from", on the send page of that wallet, makes a file for one reader, whose name is part of what gets signed. The file has the payouts to that wallet, each with the quote NEAR signed for it, and the payments right before them until they are covered. The owner signs all of it with the known address, and with the wallet as well to settle any doubt.

`proof.html` reads such a file in the reader's browser and checks that

- both signatures belong to this very text,
- the contract moved each payment out of the known address,
- NEAR signed each payout for that wallet, and the money arrived there,
- enough ZEC had gone in before each payout.

It cannot show that it was the same ZEC, because Zcash hides that. It also does not mention the owner's balance or other wallets.

Without a file of your own you can check ours. Once a day the desk makes a whole trip with test money: someone pays its wallet, the contract moves it, the ZEC arrives, and part of it comes back to a new wallet. It then opens its door for the next day, and the proof of the trip is in that same transaction, behind the call. The site reads it from there, so no server has to keep it.

## Who sees the requests

Shielded ZEC breaks the link on chain. But a node, or NEAR, that gets a question about the old address and one about a new wallet from the same IP address can put the two together. So every request of the site goes through [Nym's mixnet](https://nym.com), on two routes:

| | Route 1 | Route 2 |
|---|---|---|
| Asks about | the known address, and money on the way in | the new wallets, and money on the way back |
| BNB Chain nodes | PublicNode, Sentio | BNB Chain, dRPC |

- Each route is a Nym client of its own in a hidden frame, with its own gateway and its own exit. The second is only used once it is known to come out somewhere else than the first.
- The page cannot connect to anything. Its Content Security Policy has no `connect-src`, so a request that forgets about Nym is stopped by the browser. Only the hidden frames can reach out, to Nym's list of nodes and over `wss` to a gateway.
- If Nym cannot be reached, nothing is sent. Whoever wants to go on anyway gets `direct.html`, which is the same app without Nym and says so all the time. The page that checks a proof asks first, because a bank may well block Nym.
- Route 2 asks at times of its own, so that the times do not tie it to route 1.
- An exit that stops answering is given up, and the site goes on through another one about 25 seconds later.

Through Nym a small answer takes 0.7 to 0.9 seconds, but the first one from a service takes three or more, because the look-up of its name and the TLS handshake cross the mixnet too. Nym's client keeps one connection to each service. So a route asks a service one thing at a time, and it says hello to its node before there is anything to ask. That question is the same for everyone, and the second route opens at a random time, not when a payment comes in. The very first one goes to 1.1.1.1, which tells the route its exit's address and then looks up the other names over the same connection. A whole trip gets by with about six connections that way.

`report.html` lists every request of the site and tests this in the visitor's own browser: which IP addresses an echo service sees, whether both belong to exits in Nym's list, what happens to a request that tries to go around Nym, and how long it all takes. The result can be copied as text. On 31 December 2026 it ran on an iPhone, over the real Nym network:

| Test | Result |
|---|---|
| Address seen on route 1 | 80.190.86.162, an exit in Nym's list |
| Address seen on route 2 | 13.140.190.166, another exit in Nym's list |
| Address seen without Nym | the visitor's own, different from both |
| `fetch` to all services, and `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon` and an image to one of them, without Nym | all blocked by the browser |

| Seconds until the answer | Route | First through Nym | Later through Nym | Without Nym |
|---|---|---|---|---|
| Latest block, from PublicNode | 1 | 3.2 | 0.7 | 0.2 |
| Latest block, from BNB Chain | 2 | 3.6 | 0.7 | 0.2 |
| All prices, from NEAR | 1 | 6.0 | 2.5 | 0.1 |
| All prices, from the desk | 2 | 2.9 | 0.9 | 0.2 |

What Nym does not cover: the connection of the wallet app, links to block explorers, and loading the site itself. On the test networks the desk sends the site as well, so that one server could compare the times at which someone loads a page and asks something. The live network has no desk. On phones the site leaves out most of the packets Nym sends when there is nothing to say, because they add up to about 7 MB a minute.

## Limits

- There is no admin. The token list, the sanctions list and NEAR's signing key are fixed when the contract is deployed. If NEAR changes its key, moves stop and a new deployment is needed.
- A stolen NEAR key could take the daily cap from an open door each UTC day until its owner closes it.
- NEAR sees the addresses and amounts of every quote it signs, confidential or not, and it can refuse one.
- NEAR's signature does not say whether a swap is confidential, so the contract cannot insist on it. Whoever starts a move could hand in an ordinary quote. The money would arrive in the same place, but the swap would be on NEAR's list.
- NEAR takes ZEC at a transparent address. So on the live network anyone can see how much arrives there and when, but not who sent it. The desk on the test networks takes it at a shielded one.
- The site remembers the owner's wallets in the browser it runs in, and nowhere else. Whoever can use that browser can see them.
- The door's Zcash address is public. It should not be used for another door.
- Listed tokens other than BNB must be dollar stablecoins with 18 decimals, because one daily cap covers them all.

## Run the site

You need Node 22.18 or newer.

```
npm install
npm run dev
```

This is a tour with sample money. The payout rules, the address checks and "Look up an address" are the real ones. With `VITE_DESK=http://localhost:8787 npm run dev` it works on the test networks, once a desk runs there.

## Run it on the test networks

NEAR Intents has no test network, so two things stand in there:

- `TestNetwork.sol` deploys the same contract with test USDT and USDC that anyone can make. Next to it is a second copy with the settings of BNB Chain. Hand that one a quote from NEAR's live service and it accepts NEAR's signature, then stops at the transfer, because the real dollars are not on this network. `quote.html` and "Try NEAR" do this, and show that the contract refuses the same quote with one digit changed.
- `desk` answers with quotes in NEAR's format, signed with a key of its own. It pays out real test ZEC from a shielded wallet, and test dollars for ZEC that comes back. It also gives visitors test money and moves what lands at open doors. Test ZEC is scarce, so an address gets three test payments a day, and none when the desk could not pay out the ZEC for it. Its Zcash wallet has a second account for its own daily trip, which goes the same way as everyone else's. What is left there goes back to the desk before the next one.

The desk serves the site as well, so there is one program to run, at one address. It needs Linux with glibc 2.35 or newer (Ubuntu 22.04, Debian 12), Node 22.18 or newer and 512 MB of memory:

```
npm ci
npm run build
npm start
```

Then point a domain with https at port 8787, or a folder of one. `PORT` names another port. People reach the desk through Nym, so nothing in front of it may stop visitors who come from a data center.

The desk sets itself up. Its page at `/desk` says which address needs test BNB, how much and where to get it. Then the desk compiles the contracts, puts them on BNB testnet and hands their source to [Sourcify](https://sourcify.dev), and the site finds them. With test ZEC in its Zcash wallet it pays out too. With `NEAR_KEY` in `desk/.env`, a key from [NEAR's partner portal](https://partners.near-intents.org), `quote.html` and "Try NEAR" get confidential quotes. Without one they get ordinary ones.

That wallet is [zcash-devtool](https://github.com/zcash/zcash-devtool), the command line wallet of the Zcash developers, who publish no builds of it. `.github/workflows/zcash.yml` makes them from their source and puts them under Releases, and the desk fetches one when it first starts. On other systems you can make your own:

```
cargo install --locked --no-default-features --git https://github.com/zcash/zcash-devtool --rev 952200c305d68a05402a2ae5b5c628ee76e63194
```

Everything the desk owns is made from one secret, `DESK_SECRET`. If there is none, the desk makes one and keeps it in `desk/.env`, which git leaves out. Keep a copy of that file. The desk has no database. What it paid in ZEC is in the memos of its Zcash wallet, and what it paid in dollars is on the test contract, so a desk that lost everything but its secret goes on without paying anyone twice. All it writes down is how far it has read BNB testnet, in a file next to that wallet, because most public nodes give no more than 100 blocks at a time. `/desk` says how far it is, how many visitors its test coins are good for, and what went wrong lately.

## Run the tests

```
cd contracts && forge test
npm test
```

The contract tests check a signature NEAR published for its own SDK, compare the signed text with the output of that SDK, compare random signatures with Foundry's, and move dollars into a confidential swap that NEAR's live service signed. The site's tests use address vectors published by Zcash. The desk's tests start a private chain with Foundry, deploy everything on it, and pay an open door.

The whole trip was also made with the MetaMask 13.61 and Noir Wallet 2.3 extensions in one browser: connecting, the three signatures, a payment, the ZEC arriving in Noir, sending it on, the payout and the proof. That ran on private copies of both networks, with Zebra 8 and lightwalletd under the rules that Zcash testnet has had since block 4,726,000 (NU8). With the Rabby 0.94 extension, connecting, adding the network and the three signatures were tried there too.

For the way through Nym there was a private Nym network: six of Nym's own `nym-node` 1.42, three of them exits, each in a network of its own. The whole trip was made through it. The site was also tried there with an exit that was stopped while in use, with exits that take a connection and forward nothing, and without 1.1.1.1.

## License

MIT. The typeface is Overused Grotesk, under the SIL Open Font License in `app/src/fonts/OFL.txt`. Logos belong to their owners. The files come from `cryptocurrency-icons` (`app/src/tokens`, CC0), [trustwallet/assets](https://github.com/trustwallet/assets) (`app/src/coins`, MIT), [RainbowKit](https://github.com/rainbow-me/rainbowkit) (`app/src/wallets`, MIT), [Noir Wallet](https://github.com/NoirWallet/noir-wallet) (`noir.png`, Apache 2.0) and [web3icons](https://github.com/0xa3k5/web3icons) (`app/src/partners`, MIT).
