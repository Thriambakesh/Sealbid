# 2. SealBid's design

This document covers what SealBid does and why: the rules, the money, the design decisions, the security properties and the limitations. The course reviewers asked for the rules to be fully specified before any security claims, so this document follows that order.

## 2.1 Who is involved

| Role | Who | Can do |
|---|---|---|
| Seller | Whoever calls `createAuction` | Create an auction, claim forfeited deposits, withdraw proceeds. Cannot bid in their own auction. |
| Bidder | Anyone except the seller | Commit, replace a commitment, reveal, pay if they win, withdraw a refund if they lose |
| Anyone | Any address | Finalize after the reveal deadline, and declare a default after the payment window |

One contract, `SealBidAuctionHouse`, holds any number of auctions, each with its own ID starting from 1.

## 2.2 What the seller sets

| Parameter | Meaning | Rule |
|---|---|---|
| `commitDeadline` (T1) | Last second to commit | Must be in the future |
| `revealDeadline` (T2) | Last second to reveal | Must be after T1 |
| `deposit` (D) | Fixed deposit in wei, the same for every bidder | Must be greater than 0 |
| `reservePrice` | Minimum winning bid | Can be 0 |
| `paymentWindow` | Seconds the winner has to pay after finalize | Must be greater than 0 |
| `description` | The item | At most 256 bytes |

The web app asks for durations in minutes and converts them to these timestamps.

## 2.3 The phases and their exact boundaries

| Phase | When | What happens |
|---|---|---|
| Commit | now ≤ T1 | Bidders send a commitment and the deposit. They may replace the commitment without paying again. |
| Reveal | T1 < now ≤ T2 | Bidders send their bid and salt. A wrong pair reverts, and the bidder can retry until T2. Each bidder reveals at most once. |
| Finalize | now > T2, once | Anyone records the result. The payment window starts. |
| Payment | Until finalize time + payment window | The winner pays the bid minus the deposit |
| Settlement | After finalize | Losers withdraw refunds. The seller claims forfeits and withdraws proceeds. Anyone can declare a default once the window has passed. |

Every boundary is tested at the exact second: T1, T1+1, T2 and T2+1, and the payment deadline and one second after it.

## 2.4 The winner rule

- A bid is **eligible** only if it is at least the reserve price **and** at least the deposit. The second condition was an approved refinement, because a winning bid below the deposit would make the payment "bid minus deposit" negative.
- The **highest eligible bid** wins.
- In a **tie, the lower address wins.** The result does not depend on transaction order, so the block's proposer cannot decide a tie by ordering reveals.
- The contract updates a running highest bid on every reveal, so `finalize` needs no loop.
- If no eligible bid was revealed, the auction ends with **no winner.**

## 2.5 Where the money goes

| Outcome | Bidder's deposit | Extra ETH | Seller receives |
|---|---|---|---|
| Winner pays | Counts toward the bid | Pays bid minus deposit | The full winning bid |
| Winner does not pay in time | Goes to the seller (`declareDefault`) | None | The deposit |
| Valid revealer who lost | Refunded (`withdrawRefund`) | None | Nothing from them |
| Valid revealer whose bid was below the reserve or deposit | Refunded | None | Nothing from them |
| Never revealed | Forfeited, and the seller claims it (`claimForfeits`) | None | The deposit |
| No winner at all | Every valid revealer is refunded, and non-revealers still forfeit | None | Only forfeited deposits |

**All payments are pull-based.** The contract credits balances, and people withdraw their own money. It never loops over users to pay them. In the tests, a complete auction leaves the contract holding exactly 0 ETH, and the same was confirmed on the local node during the MetaMask demo.

## 2.6 Why each design decision was made

| Decision | Reason |
|---|---|
| Commit-reveal with a salted hash | Bids must stay hidden on a public blockchain, and the salt stops anyone guessing the bid |
| Bind chain ID, contract, auction ID and bidder into the hash | A commitment cannot be copied by another bidder, or replayed in another auction, deployment or chain |
| `abi.encode`, not `abi.encodePacked` | `encodePacked` can give two different inputs the same bytes. `abi.encode` pads every value to 32 bytes, so it cannot. |
| SHA-256, not Keccak-256 | It matches the base paper. Keccak-256 would cost slightly less gas. |
| Fixed deposit, the same for everyone | A variable deposit would hint at the bid size. The deposit also punishes not revealing. |
| Ties go to the lower address | The proposer cannot decide a tie by ordering transactions |
| Running highest bid | `finalize` is cheap and has no loop |
| Pull payments | One address that rejects ETH cannot block anyone else, and there is no loop |
| One contract, many auctions | Simpler to deploy and verify, and one place for all events |
| No administrator | Nobody can change bids or results, and a test checks the list of state-changing functions |
| Seller cannot bid | Stops the obvious form of shill bidding |

## 2.7 The ten approved refinements

The original brief left some gaps. These changes were proposed, approved and recorded in `DECISIONS.md`:

1. A bid must cover both the reserve **and** the deposit to win.
2. `claimForfeits` accepts at most 100 addresses per call, so no loop is unbounded.
3. A zero commitment is rejected, so zero can safely mean "no commitment".
4. The payment window must be greater than 0. Times are stored as `uint64`, so their sum cannot overflow.
5. The description is at most 256 bytes.
6. The winner can pay while now ≤ finalize time + window. Default can be declared only after that.
7. Forfeits, defaulted deposits and payments are credited to the seller and withdrawn later.
8. `claimForfeits` skips addresses that never committed, revealed, or were already claimed.
9. An auction with no eligible bid ends with the status `NoWinner`.
10. A commitment can be replaced until T1, but never after.

## 2.8 Security properties

Each property has a mechanism and at least one test, listed in `docs/SECURITY.md`.

| Property | What it means in SealBid | Mechanism |
|---|---|---|
| Confidentiality | Bids are hidden until reveal | Only a salted hash is sent, and every deposit is the same amount |
| Integrity | A committed bid cannot change after T1 | Commits close at T1, and a reveal must match the hash |
| Authentication | Only the committing address can reveal | `msg.sender` is part of the hash, and transactions are signed |
| Authorization | Seller-only, winner-only and bidder-only actions | Role checks that revert with `NotSeller`, `NotWinner` and similar errors |
| Non-repudiation | A bidder cannot deny a recorded action | Signed transactions and events |
| Verifiability | Anyone can check the result | Public events, and "Verify winner" recomputes the result from them |
| Privacy (partial) | Bidders are pseudonymous addresses | Revealed bids become public, including losing ones |
| Collusion resistance | The four guarantees below | See the next section |

## 2.9 Collusion resistance, precisely

The reviewers said collusion resistance must be defined carefully. SealBid guarantees exactly four things:

1. **No early visibility.** Nobody can read a bid from the chain before its owner reveals it. This includes the seller, validators and other bidders.
2. **No copying or replaying.** A commitment is bound to its bidder, auction, contract and chain.
3. **No influence through ordering.** Ties go to the lower address.
4. **No silent manipulation by an auctioneer.** There is no auctioneer or administrator, and anyone can recompute the winner from public events.

It does **not** protect against:
- bidders agreeing on prices off-chain before they commit;
- a seller bidding through a second address;
- a validator censoring reveal transactions.

## 2.10 Limitations

- **No fund binding.** The fixed deposit does not prove the winner can afford the bid. The base paper uses one-time addresses and DECO for this.
- **Revealed bids are public,** including losing ones.
- **Off-chain bid rigging** cannot be prevented by any commit-reveal scheme.
- **A validator could censor a reveal.** A longer reveal window lowers the risk.
- **Shill bidding.** A seller can bid through a second address. Forfeited and defaulted deposits go to the seller, so the seller can place a high fake bid, refuse to pay, and recover the deposit. That effectively cancels the auction at little more than gas cost.
- **Selective non-reveal.** A bidder can watch earlier reveals and choose not to reveal, at the cost of the deposit.
- **Tie advantage.** A bidder can generate low addresses in advance to improve their chance in a tie.
- **No delivery check.** The contract does not verify that the item is delivered.
- **Lost keys.** A bidder who loses the reveal key file and browser data cannot reveal, and forfeits the deposit.
