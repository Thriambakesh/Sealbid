# Decisions

This file records design decisions, the reasons for them, and the exact tool versions.

## Tool versions

Runtime versions on the development machine:

| Tool | Version |
|---|---|
| Node.js | 22.16.0 |
| npm | 11.4.2 |
| Python | 3.12.10 |
| Git | 2.50.0 |

Pinned project dependencies:

| Area | Package | Version |
|---|---|---|
| Solidity | solc | 0.8.38, optimizer on with 200 runs, EVM target `osaka` |
| Contracts | hardhat | 3.22.0 |
| Contracts | @nomicfoundation/hardhat-toolbox-viem | 5.0.7 |
| Contracts | @nomicfoundation/hardhat-viem | 3.1.0 |
| Contracts | @nomicfoundation/hardhat-viem-assertions | 3.1.5 |
| Contracts | @nomicfoundation/hardhat-network-helpers | 3.0.12 |
| Contracts | @nomicfoundation/hardhat-node-test-runner | 3.1.2 |
| Contracts | @nomicfoundation/hardhat-ignition | 3.1.10 |
| Contracts | @nomicfoundation/hardhat-ignition-viem | 3.1.6 |
| Contracts | @nomicfoundation/ignition-core | 3.1.11 |
| Contracts | @nomicfoundation/hardhat-keystore | 3.1.2 |
| Contracts | @nomicfoundation/hardhat-verify | 3.1.5 |
| Contracts | @openzeppelin/contracts | 5.6.1 |
| Contracts | @types/node | 22.20.5 |
| Shared | typescript | 6.0.3 |
| Shared | viem | 2.58.0 |
| Frontend | react, react-dom | 19.3.1 |
| Frontend | @types/react, @types/react-dom | 19.3.0 |
| Frontend | vite | 8.3.8 |
| Frontend | @vitejs/plugin-react | 6.3.0 |
| Frontend | wagmi | 3.7.11 |
| Frontend | @tanstack/react-query | 5.108.0 |
| Engine | pytest | 9.2.0 |
| Engine | matplotlib | 3.11.2 |

## Protocol decisions approved by the team

These refine Section 3 of the project brief.

1. **Minimum winning bid.** A revealed bid can win only if it is at least `max(reservePrice, deposit)`. Otherwise `winningBid - deposit` could underflow and the winner could never pay. A lower bid is still a valid reveal and its deposit is refunded. The reserve price can still be 0.
2. **Forfeit batch limit.** `claimForfeits` accepts at most 100 addresses per call, so it has no unbounded loop. The seller can call it again for more.
3. **Zero commitment rejected.** `bytes32(0)` is not accepted as a commitment, so it can safely mean "no commitment".
4. **Payment window.** `paymentWindow` must be greater than 0. Times are stored as `uint64`, so adding the window to the finalize time cannot overflow in `uint256` arithmetic.
5. **Description limit.** `description` is at most 256 bytes.
6. **Payment boundary.** The winner can pay while `now <= finalizedAt + paymentWindow`. Default can be declared only after that moment.
7. **Pull payments for the seller.** Forfeited deposits, defaulted deposits and winning payments are credited to the seller's proceeds and withdrawn with `withdrawProceeds`.
8. **Skipped forfeits.** `claimForfeits` skips addresses that never committed, revealed, or were already claimed.
9. **Explicit no-winner result.** An auction with no eligible bid ends as `NoWinner`. Paying or declaring default then reverts.
10. **Integrity wording.** A bidder may replace a commitment until T1. After T1, the committed bid cannot change.

## Design reasoning

- **Lower address wins ties.** The result does not depend on transaction order. With "earliest reveal wins", a miner could decide a tie by ordering transactions.
- **`sha256` for commitments.** It matches the base paper. `keccak256` would cost less gas.
- **Seller incentive is documented, not changed.** Forfeited and defaulted deposits go to the seller, so a seller bidding through a second address can recover those deposits. The seller can use this to influence or effectively cancel an auction at little more than gas cost. The collusion-resistance claim must not say otherwise.
- **Additional limitations to document.** The contract cannot confirm item delivery. Bidders can generate low addresses to improve their chances in ties. A bidder can see earlier reveals and choose not to reveal, at the cost of the deposit.

## Contract structure

- **Auction IDs start at 1.** A stored seller of `address(0)` means that the auction does not exist.
- **No separate winner field.** After the reveal deadline the highest bidder cannot change, so `highestBidder` and `highestBid` become the winner and winning bid at finalize. This avoids storing the same value twice.
- **Stored status and derived phase.** `Status` stores results that need a transaction. `getPhase` combines it with the current time, so Commit, Reveal, AwaitingFinalize and PaymentOverdue need no transaction.
- **Guards on ETH-sending functions.** Only `withdrawRefund` and `withdrawProceeds` send ETH, so only they use `nonReentrant`.
- **One event per claimed forfeit.** The public log shows exactly whose deposit was claimed.

## Testing and measurement

- **Test helpers live outside `test/`.** Hardhat treats every file in `test/` as a test, so `test-support/helpers.ts` is kept separately and is not counted.
- **The malicious test contract is compiled but never deployed by the project scripts.** `ReentrancyAttacker.sol` is used only by tests.
- **Winner recomputation is shared.** `shared/winner.ts` is used by the tests and will be used by the frontend's "Verify winner" button, so both check the same rule.
- **Gas figures come from a script.** `npm run gas` writes `docs/results/gas.md` from receipts, so the numbers are not copied by hand. `npm run test:gas-stats` writes `docs/results/gas-stats.json` across the whole test suite.

## Frontend

- **Local blocks every 2 seconds.** Hardhat normally mines only when a transaction arrives, so the chain's clock would stop between actions. The `demo` network keeps time moving.
- **Phases follow the browser clock.** `shared/phase.ts` follows the contract's `getPhase`, and tests compare the two. The page can then change phase the moment a deadline passes.
- **Transactions are checked first.** The app simulates each call against the next block, which gives a readable contract error before MetaMask opens.
- **Reveal keys are stored per commitment.** A replacement that fails cannot overwrite the key for the bid still on-chain. The key is saved and downloaded before the commit is sent.
- **A committed ABI file.** `shared/abi.ts` lets a fresh clone build the frontend without compiling contracts, and a test checks that it matches the compiled contract.
- **Local deployment files are ignored by git.** `localhost.json` only applies to a running node. Sepolia's deployment file will be committed.
- **Visual design.** The crosshatch comes from security-envelope linings and marks sealed bids. System fonts keep the demo working offline with no extra dependency.

## Sepolia

- **Deployed address:** `0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74`, recorded in `contracts/deployments/sepolia.json`.
- **Event history in small ranges.** The free Alchemy plan allows 10 blocks per log request. `shared/logs.ts` first tries one request for the whole range, then falls back to 10-block ranges, 4 at a time. The frontend and `sepolia-report.ts` both use it.
- **The RPC URL is visible in the browser.** `VITE_SEPOLIA_RPC_URL` is built into the local app. That is acceptable for a free key used in a local demo, but a publicly hosted app would need a restricted key.
- **Separate gas measurements.** Sepolia used more gas than the local `osaka` simulation, so `gas.md` (local) and `sepolia.md` (Sepolia) are reported separately rather than mixed.

## Concurrency engine

- **Storage keys mirror the contract.** Examples are `("auction", id, "highest_bid")` and `("bid", id, bidder, "revealed")`. Each key's value and version are stored together in one tuple, so a reader never sees them out of step.
- **ETH balances are not part of the modelled state.** Every payable call would otherwise touch the contract's balance, turning one key into a conflict for every deposit and payment. Storage is what OptSmart-style executors track, so the engine records ETH amounts only as each transaction's value and return.
- **The workload's auctions exist before the block starts.** Creating them inside the block would make the shared auction counter a conflict for every creation, which the experiments are not about.
- **Four phases.** The brief lists commits, reveals, then finalizes and refunds. Refunds need the auction to be finalized first, so finalize and settlement (payments and refunds) are separate phases. Transactions within a phase run in parallel.
- **The auction count is derived.** An auction with k bidders adds 3k + 1 transactions. The engine fixes the transaction count and conflict share, then derives how many other auctions are needed, with 4 bidders each. The actual conflict share and transaction count of every block are recorded in the CSVs, and can differ from the request by up to 3 transactions.
- **Simulated work is split around the contract logic.** A transaction does half its hashing before the contract logic and half after it. Real execution reads storage throughout a transaction, which leaves a gap between reading and committing. With all the work done first, conflicts almost never happened, because the read-to-commit gap was a few microseconds.
- **Calibrated work.** One 64 KB SHA-256 takes about 0.03 ms on the development machine, so the benchmark measures this at start-up and repeats the hash to reach about 1 ms per transaction, 1.5 times that for reveals.
- **A safe retry for unexpected errors.** If a transaction raises a Python error while its reads are out of date, OCC treats it as a conflict and retries. If its reads are still current, the error is a real bug and is raised.
- **Every benchmark run is checked.** `bench.py` replays each OCC run serially in its commit order and stops if the state or results differ.

## Tooling decisions

- **Hardhat 3 with viem and Node's test runner.** This is Hardhat's recommended setup, and it lets the tests and the frontend use the same library.
- **TypeScript 6.0.3.** Hardhat 3.22.0 is itself developed against TypeScript 6.0, and wagmi requires at least 5.9.3.
- **Built-in gas statistics.** `hardhat-gas-reporter` 2.3.0 supports only Hardhat 2. Step 3 will use `hardhat test --gas-stats`, plus transaction receipts for specific cases such as first commit versus overwrite.
- **npm workspaces.** `contracts/` and `frontend/` share one `node_modules`, so `shared/commitment.ts` can import the same viem from both.
- **No router library.** The frontend has only three pages, so a small hash-based switch is enough.
- **`.env` loading without a library.** `hardhat.config.ts` uses Node's built-in `process.loadEnvFile`.
- **Pinned EVM target.** `osaka` is the default target of solc 0.8.38. Pinning it keeps gas figures reproducible. Sepolia compatibility will be confirmed at deployment in Step 5.
- **Simulated work calibration.** One SHA-256 of 64 KB took a median of 0.0299 ms on the development machine, over 2,000 runs, not about 1 ms. Step 6 will repeat the hash to reach about 1 ms per transaction and will record the calibration.
