# 3. The smart contract

The contract is `contracts/contracts/SealBidAuctionHouse.sol`, written in Solidity 0.8.38 and compiled with the optimizer on. This document covers every function, how one bid travels from the browser to the blockchain, where the data is stored, why each operation costs what it does, the safety mechanisms, and the tests.

## Every function at a glance

Checks run in the order shown. The first failed check reverts with that custom error, and nothing changes. Every auction function first reverts with `AuctionNotFound` if the auction ID does not exist.

| Function | Who | Checks, in order | Effects | Event |
|---|---|---|---|---|
| `createAuction(T1, T2, deposit, reserve, window, description)` | Anyone, who becomes the seller | now < T1 < T2 (`InvalidDeadlines`). Deposit > 0 (`InvalidDeposit`). Window > 0 (`InvalidPaymentWindow`). Description ≤ 256 bytes (`DescriptionTooLong`). | Stores the auction under the next ID | `AuctionCreated` |
| `commitBid(id, commitment)`, payable | Anyone but the seller | now ≤ T1 (`CommitPhaseOver`). Not the seller (`SellerCannotBid`). Commitment not zero (`InvalidCommitment`). `msg.value` is exactly the deposit for a first commit, or 0 for a replacement (`IncorrectDeposit`). | Stores or replaces the commitment | `BidCommitted` |
| `revealBid(id, bid, salt)` | The committing bidder | now > T1 (`RevealNotStarted`). now ≤ T2 (`RevealPhaseOver`). Has a commitment (`NoCommitment`). Not already revealed (`AlreadyRevealed`). The hash matches (`InvalidReveal`). | Marks the bid revealed, stores the amount, and updates the highest bid if this one is eligible and higher, or ties with a lower address | `BidRevealed` |
| `finalize(id)` | Anyone | now > T2 (`RevealNotOver`). Not already finalized (`AlreadyFinalized`). | Records the finalize time. Sets the status to `AwaitingPayment`, or `NoWinner` if there is no eligible bid. | `AuctionFinalized` |
| `payWinningBid(id)`, payable | The winner | Finalized (`NotFinalized`). Awaiting payment (`NoPaymentDue`). Is the winner (`NotWinner`). Within the window (`PaymentWindowOver`). `msg.value` is the bid minus the deposit (`IncorrectPayment`). | Status `Paid`. Credits the full bid to the seller. | `WinnerPaid` |
| `declareDefault(id)` | Anyone | Finalized and awaiting payment. The window has closed (`PaymentWindowOpen`). | Status `Defaulted`. Credits the deposit to the seller. | `WinnerDefaulted` |
| `withdrawRefund(id)` | A losing revealer | Finalized (`NotFinalized`). Revealed (`NotRevealed`). Not the winner (`WinnerCannotRefund`). Not already refunded (`AlreadyRefunded`). | Marks refunded, then sends the deposit. Guarded by `nonReentrant`. | `RefundWithdrawn` |
| `claimForfeits(id, bidders[])` | The seller | Is the seller (`NotSeller`). now > T2 (`RevealNotOver`). At most 100 addresses (`TooManyBidders`). | Marks each committed, unrevealed, unclaimed bidder as forfeited, and credits their deposits. Skips everyone else. | `ForfeitClaimed`, once per bidder |
| `withdrawProceeds()` | Any seller | Balance is not zero (`NothingToWithdraw`) | Sets the balance to zero, then sends it. Guarded by `nonReentrant`. | `ProceedsWithdrawn` |

A failed ETH transfer reverts with `TransferFailed`, and the whole withdrawal is undone.

**Read-only functions** for the web app:
- `computeCommitment` computes a commitment.
- `getAuction` returns an auction's details.
- `getPhase` returns the current phase.
- `getBidderStatus` returns one bidder's commitment, amount and flags.
- `getHighestBid` returns the current leader.
- `getPaymentDeadline` returns when the winner must pay by.
- `auctionCount` and `proceeds` read those values directly.

## How the contract replaces an auctioneer

An Ethereum smart contract is a program stored at an address on the blockchain. Its code cannot change after deployment, and every node runs it identically. Nobody can change a function's result or skip its checks, so the contract can replace a trusted auctioneer.

SealBid is one contract, `SealBidAuctionHouse`, in `contracts/contracts/SealBidAuctionHouse.sol`. It holds every auction in storage, holds deposits and payments in ETH, and enforces the rules in its functions.

## Following one bid from click to blockchain

1. **The browser creates a salt.** In `frontend/src/components/AuctionActions.tsx` (`CommitForm`), `crypto.getRandomValues` makes 32 random bytes. This is the browser's cryptographic random number generator, not `Math.random`.
2. **The browser computes the commitment.** `shared/commitment.ts` computes `sha256(abi.encode(chainId, contractAddress, auctionId, bidder, bidAmount, salt))` with viem. The same file is used by the tests, so the browser and the tests cannot drift apart.
3. **The bid and salt are saved first.** `frontend/src/lib/revealStorage.ts` stores the reveal key in localStorage under its commitment, and downloads it as a JSON file, before anything is sent.
4. **The app checks the call.** `frontend/src/hooks/useTransaction.ts` runs the call against the next block (`blockTag: "pending"`) without sending it. If the contract would revert, the app decodes the custom error into a readable message before MetaMask opens.
5. **MetaMask signs.** The transaction holds the contract address, the encoded call (`commitBid(auctionId, commitment)`), the deposit as `value`, and a gas limit. MetaMask signs it with the bidder's private key. The signature proves who sent it, which is where non-repudiation comes from.
6. **A node accepts it and a block includes it.** On Sepolia, a validator puts the transaction in a block about every 12 seconds. Locally, Hardhat mines a block every 2 seconds.
7. **Every node executes `commitBid`.** The EVM checks the rules in order and reverts with a custom error if one fails. Otherwise it stores the commitment and emits `BidCommitted`. A revert undoes every change, but the sender still pays for the gas used.
8. **The app sees the result.** It waits for the receipt, then reads the new state and events. The bid shows as "Sealed" because only the hash is on-chain.

The reveal works the same way. `revealBid(auctionId, bidAmount, salt)` recomputes the hash with `msg.sender`, and continues only if it matches the stored commitment.

## Where the data lives (storage layout)

Contract storage is a huge array of 32-byte slots. Solidity assigns slots in the order variables are declared. These were checked by reading the raw slots on Hardhat:

| Slot | Variable |
|---|---|
| 0 | `auctionCount` |
| 1 | `proceeds` mapping (seller → ETH owed) |
| 2 | `auctions` mapping (auction ID → `Auction`) |
| 3 | `bids` mapping (auction ID → bidder → `Bid`) |

OpenZeppelin's `ReentrancyGuard` keeps its flag in a separate, fixed "namespaced" slot, so it does not shift these numbers.

**Mappings.** A mapping stores nothing at its own slot. The entry for key `k` lives at `keccak256(k, slot)`, so `auctions[1]` starts at `keccak256(1, 2)`. A nested mapping applies this twice: `bids[1][alice]` lives at `keccak256(alice, keccak256(1, 3))`.

**Packing.** An `Auction` uses 7 slots, because Solidity packs small fields that fit together:

| Offset | Contents | Why |
|---|---|---|
| +0 | `seller` (20 bytes) + `commitDeadline` (8 bytes) + `status` (1 byte) | 29 bytes fit in one 32-byte slot |
| +1 | `highestBidder` (20) + `revealDeadline` (8) | |
| +2 | `paymentWindow` (8) + `finalizedAt` (8) | |
| +3 | `deposit` | `uint256` needs a full slot |
| +4 | `reservePrice` | |
| +5 | `highestBid` | |
| +6 | `description` | A short string is stored in its slot, along with its length |

A `Bid` uses 3 slots: `commitment`, then `amount`, then the three flags `revealed`, `refunded` and `forfeited`, packed together. Timestamps are `uint64` partly so they pack, and partly so `finalizedAt + paymentWindow` cannot overflow when added as `uint256`.

## Why the gas numbers are what they are

Storage dominates the cost. Since the Berlin and London upgrades:

- The first time a transaction touches a slot costs an extra 2,100 gas. Later touches in the same transaction do not.
- Writing a non-zero value into an empty slot costs 20,000 gas.
- Changing a slot that already holds a non-zero value costs 2,900 gas.
- Every transaction pays a base cost of 21,000.

| Comparison | Measured difference | Explanation |
|---|---:|---|
| First commit (51,161) vs overwrite (31,944) | 19,217 | A first commit reads `deposit` (2,100) and fills the empty commitment slot (20,000). An overwrite skips the deposit read and changes an existing value (2,900). 2,100 + 20,000 − 2,900 = 19,200. |
| Reveal that sets the first highest bid (106,184) vs one that replaces it (89,072) | 17,112 | Both have already read `highestBid`. Filling it from empty costs 20,000, and changing it costs 2,900. 20,000 − 2,900 = 17,100. |

The predicted differences match the measured ones to within 17 gas. Small extras, such as memory and calldata, account for the rest.

So the costliest reveal is expensive because it fills `highestBid` for the first time. Every reveal also fills the bidder's empty `amount` and `revealed` slots. That work in `revealBid` is what lets `finalize` run without a loop. Measured figures are in `docs/results/gas.md`.

**Sepolia used more gas** for the same functions, especially those that write new data: 7 times as much for deployment, and 2.7 times for a first commit. The local network simulates the `osaka` rules, and Sepolia priced new storage higher. The cause has not been confirmed, so the two sets of figures are reported separately in `gas.md` and `sepolia.md`.

## Blockchain features each rule depends on

| Feature | What it gives SealBid | Where |
|---|---|---|
| `msg.sender` | The verified sender of a transaction. It decides the bidder in the commitment, and every role check | `commitBid`, `revealBid`, role checks |
| `msg.value` | ETH sent with the call. The deposit must be exact, and a payment must equal bid minus deposit | `commitBid`, `payWinningBid` |
| `block.timestamp` | The block's time, which decides every phase | Each function's deadline check |
| `block.chainid`, `address(this)` | Bound into the hash, so commitments cannot be replayed on another chain or deployment | `computeCommitment` |
| `sha256` | A hash function built into the EVM (a precompile), matching the base paper | `computeCommitment` |
| Events | Logs stored with each transaction. Contracts cannot read them, but apps can | Event log, "Verify winner" |
| Reverts and custom errors | A failed rule undoes the whole transaction. The error's name explains why | Every rule |
| Immutability | Nobody, including the deployer, can change the rules afterwards | There is no admin function, and a test checks this |

## Safety mechanisms

- **Checks, effects, interactions.** `withdrawRefund` and `withdrawProceeds` check the rules, update storage, then send ETH. A malicious receiver calling back in would find the state already updated.
- **ReentrancyGuard.** A second guard on both functions that send ETH. Attack 9 tests it with `contracts/contracts/test/ReentrancyAttacker.sol`.
- **Pull payments.** The contract never loops over users to pay them. Each person withdraws their own money, so one address that rejects ETH cannot block anyone else.
- **Bounded loops.** The only loop is in `claimForfeits`, and it is limited to 100 addresses.

## The tests

The contract has 130 tests, all passing. They run on Hardhat's simulated network using Node's built-in test runner and viem. Each test deploys a fresh contract, so tests cannot affect each other. `networkHelpers.time` moves the chain's clock to exact seconds, which makes the boundary tests possible.

| File | Tests | What it proves |
|---|---:|---|
| `auctionHouse.test.ts` | 87 | Every function's success path, every custom error, every phase boundary at the exact second, and that a full auction leaves the contract holding 0 ETH |
| `attacks.test.ts` | 15 | The 14 named attacks, plus a second reentrancy attack on `withdrawProceeds` |
| `security.test.ts` | 15 | Each security property and collusion guarantee |
| `shared.test.ts` | 9 | The browser's phase logic, reveal-key handling and log fetching match the contract, and the committed ABI is current |
| `commitment.test.ts` | 3 | The TypeScript commitment helper and the contract give identical hashes |
| `setup.test.ts` | 1 | The contract deploys |

**The 14 attacks:**
1. Revealing with the wrong bid or salt is rejected, and nothing changes.
2. Copying another bidder's commitment and revealing their values fails.
3. Reusing a commitment from auction 1 in auction 2 fails.
4. Committing after T1, revealing before T1, and revealing after T2 all fail.
5. A wrong deposit, or a second deposit when replacing a commitment, fails.
6. Revealing, refunding, finalizing or paying twice fails.
7. The winner trying to withdraw a refund fails.
8. A bidder who never revealed gets no refund, and the seller can claim the deposit.
9. A reentrancy attacker cannot re-enter `withdrawRefund`.
10. Two equal bids revealed in either order give the same winner, the lower address.
11. Copying a pending reveal transaction gains nothing.
12. A winner who does not pay loses the deposit to the seller.
13. The seller cannot bid.
14. With no bids above the reserve, nobody wins and every valid revealer is refunded.

**How the reentrancy test works.** `contracts/contracts/test/ReentrancyAttacker.sol` is a malicious contract used only in tests. When it receives ETH, it immediately tries to call `withdrawRefund` again. The test checks three things: the attacker received exactly one deposit, the second call failed, and it failed with OpenZeppelin's `ReentrancyGuardReentrantCall` error.

**How gas is measured.** `contracts/scripts/measure-gas.ts` runs each scenario on the simulated network, and reads `gasUsed` from each transaction receipt. It writes `docs/results/gas.md` automatically, so no number is copied by hand. Two runs gave identical reports.
