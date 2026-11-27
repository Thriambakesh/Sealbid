# 4. The web app and the networks

The web app is in `frontend/`, built with React, Vite, TypeScript, wagmi and viem. It runs in the browser, reads the chain through an RPC provider, and asks MetaMask to sign transactions. Code shared with the tests lives in `shared/`.

## The pieces

```
Browser (React app)
  ├─ reads state and events ──► RPC provider (Hardhat node locally, Alchemy on Sepolia) ──► chain
  └─ asks to sign ──► MetaMask ──► signed transaction ──► RPC provider ──► chain
```

| File | Job |
|---|---|
| `frontend/src/wagmi.ts` | Configures the two networks (local and Sepolia) and the MetaMask connector |
| `frontend/src/lib/contract.ts` | Finds the contract address for the selected network in `contracts/deployments/*.json` |
| `frontend/src/hooks/useTransaction.ts` | Checks each call, sends it through MetaMask, waits for the receipt and reports progress |
| `frontend/src/hooks/useAuctionData.ts` | Reads auctions, bidder status and the event history |
| `frontend/src/components/AuctionActions.tsx` | Shows only the actions valid for this phase and this account |
| `shared/commitment.ts` | Computes the commitment, used by both the app and the tests |
| `shared/revealKey.ts` | Creates, checks and reads reveal keys |
| `shared/phase.ts` | Works out the phase from the clock, following the contract's `getPhase` |
| `shared/winner.ts` | Recomputes the winner from public events |
| `shared/logs.ts` | Fetches events in small block ranges when the RPC provider limits them |
| `shared/errors.ts` | A readable message for every contract error |

## The three pages

- **Auction list:** every auction with its phase, a live countdown, the reserve price and the deposit.
- **Create auction:** a form where deadlines are entered as durations in minutes.
- **Auction page:** the actions for the current phase and account, the bid list, the event log, the details and "Verify winner".

## What happens on each action

**Every transaction follows the same path in `useTransaction.ts`:**
1. Check that a wallet is connected and on the selected network.
2. Encode the call with the ABI.
3. **Simulate it** against the next block (`blockTag: "pending"`). If it would revert, decode the custom error and show a readable message, without opening MetaMask.
4. Ask MetaMask to sign and send it.
5. Wait for the receipt, then refresh the data.

The page shows each stage: "Checking", then "Confirm in MetaMask", then "Waiting", then "Confirmed", or a readable error. Cancelling in MetaMask shows "You cancelled this request in your wallet."

**Committing a bid:**
1. `crypto.getRandomValues` creates a 32-byte salt. This is the browser's secure random generator.
2. The commitment is computed with `shared/commitment.ts`.
3. The reveal key (bid, salt, auction, bidder, contract, chain and commitment) is **saved to localStorage and downloaded as a file before anything is sent.** If the browser closed straight after signing, the key would still be safe.
4. Keys are stored under their commitment. Replacing a bid creates a new key without deleting the old one, so a replacement that fails can never destroy the key for the bid still on-chain.
5. A warning explains that losing the key and the browser data means losing the deposit.

**Revealing a bid:**
1. The app looks for a saved key matching the on-chain commitment.
2. If there is none, the bidder loads the downloaded file. The app rejects a damaged or edited file, because the commitment no longer matches, and a key for a different bid, auction, contract or chain.
3. The bidder clicks "Reveal bid" and signs.

**Verify winner:** `shared/winner.ts` takes every `BidRevealed` event and applies the contract's rule: eligible only if the bid is at least the reserve and the deposit, highest wins, lower address wins a tie. It compares the result with the contract's stored winner. It is only enabled once the event history has loaded. Before that fix, a failed history load on Sepolia once made it compare against zero events.

**Phase display.** The page works out the phase from the browser clock using `shared/phase.ts`, so it updates the moment a deadline passes. A test checks it agrees with the contract's `getPhase` at every stage.

## The local node

`npm run local:node` starts Hardhat's simulated chain with 20 funded test accounts. Normally Hardhat only mines a block when a transaction arrives, so the chain's clock would stop between actions, and deadlines would never seem to pass. SealBid's `demo` network mines a block every 2 seconds to keep time moving. `npm run local:deploy` deploys the contract and creates three sample auctions.

## Sepolia

- **Deployment.** The contract is at `0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74`. It was deployed with `npm run deploy:sepolia --workspace contracts`, using a test wallet's key from `.env`, which git never commits.
- **The live auction.** One full auction ran through the web app and MetaMask in Brave. Two bidders committed and both revealed, and it was finalized and verified. The winner paid, the loser was refunded and the seller withdrew. All 10 transactions succeeded, and each links to Etherscan in `docs/results/sepolia.md`.
- **A real-world problem found and fixed.** The free Alchemy plan only allows event lookups covering 10 blocks at a time. The app now fetches history in 10-block pieces, 4 at a time, and remembers what it has already fetched.
- **Gas was higher on Sepolia** for every function, especially those that store new data: 7 times as much for deployment and 2.7 times for a first commit, against 1.2 times for finalize. The local network simulates the `osaka` rules. The exact cause on Sepolia was not confirmed, so the two sets of figures are reported separately.

## Lessons from the MetaMask demo

- **Brave's wallet.** Brave's built-in wallet takes over unless `brave://settings/wallet` is set to "Extensions (no fallback)".
- **Network per site.** Newer MetaMask versions choose the network per website. The app's "Switch to Local node" button asks MetaMask to switch.
- **Imported accounts.** Accounts must be connected to the site in MetaMask before the app can use them.
- **Reveal timing.** A 3-minute reveal period was too short to talk through. One local auction ended with no reveals, which still demonstrated forfeits correctly. The demo guide now uses 5 minutes.

## Summary: deployment and networks

- **Local.** `npm run local:node` starts Hardhat's simulated chain with 20 funded test accounts. `npm run local:deploy` runs `contracts/scripts/deploy.ts` and `seed.ts`.
- **Sepolia.** A public test network with real nodes and free test ETH. `deploy.ts` signed the deployment with the key in `.env`. The address is in `contracts/deployments/sepolia.json`, and every transaction is in `docs/results/sepolia.md`.
- **RPC.** The app reads the chain through an RPC provider. Locally that is Hardhat, and on Sepolia it is Alchemy. MetaMask is only used to sign. The free Alchemy plan allows 10 blocks per log request, so `shared/logs.ts` fetches event history in 10-block pieces.

## Summary: how the web app talks to the contract

- **ABI.** `shared/abi.ts` describes every function, event and error, so viem can encode calls and decode results. A test checks that it matches the compiled contract.
- **wagmi.** React hooks for connecting MetaMask (`useConnect`), reading the contract (`useReadContract`), and sending transactions (`useSendTransaction`).
- **viem.** The lower-level library that encodes calls, computes the commitment hash, decodes errors and fetches events.
- **Phase display.** `shared/phase.ts` follows the contract's `getPhase`, but uses the browser's clock, so the page updates the moment a deadline passes. A test compares the two.
- **Verify winner.** `shared/winner.ts` recomputes the winner from public `BidRevealed` events, using the contract's rule, then compares it with the contract. This is verifiability in practice.
