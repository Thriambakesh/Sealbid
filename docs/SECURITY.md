# SealBid security

This document maps each security property to the mechanism that provides it and the tests that demonstrate it. The auction rules are specified first in Section 3 of the project brief and in `DECISIONS.md`. Tests are in `contracts/test/`.

Run them from the repository root:

```powershell
npm run test:contracts
```

## Security properties

| Property | What it means in SealBid | Mechanism | Tests that demonstrate it |
|---|---|---|---|
| Confidentiality | Bids are hidden until reveal | Only a salted SHA-256 commitment is sent during bidding. Every bidder sends the same fixed deposit. | `security.test.ts`: "confidentiality: a commit exposes neither the bid in its data nor through its value"; "confidentiality: guessing a bid without the salt does not match the commitment" |
| Integrity | A committed bid cannot change after T1 | `commitBid` closes at T1, and `revealBid` must match the stored commitment. | `security.test.ts`: "integrity: a commitment cannot be replaced after T1 or revealed as another bid"; `attacks.test.ts`: "attack 1: revealing with the wrong bid or salt is rejected and nothing changes" |
| Authentication | Only the committing address can reveal | `revealBid` hashes `msg.sender` into the commitment, and every transaction is signed by its sender. | `security.test.ts`: "authentication: only the committing address can reveal its bid"; `attacks.test.ts`: "attack 2: copying another bidder's commitment and revealing their values fails"; "attack 11: someone copying a pending reveal transaction gains nothing" |
| Authorization | Seller-only, winner-only and bidder-only actions are enforced | Role checks use `msg.sender` and revert with `NotSeller`, `NotWinner`, `NotRevealed`, `WinnerCannotRefund` or `SellerCannotBid`. | `security.test.ts`: "authorization: seller-only, winner-only and bidder-only actions reject other callers"; `attacks.test.ts`: "attack 7: the winner trying to withdraw a refund fails"; "attack 13: the seller trying to bid fails" |
| Non-repudiation | A bidder cannot plausibly deny a recorded action | Transactions carry the sender's signature, and events link the action to the sender. | `security.test.ts`: "non-repudiation: a commit is signed by the bidder and recorded in an event" |
| Verifiability / provenance | The auction history is public and the winner can be recomputed | State changes emit events. `shared/winner.ts` recomputes the result from `BidRevealed` events using the contract's rule. | `security.test.ts`: "verifiability: anyone can recompute the winner from public events"; "verifiability: the recomputed result ignores bids below the reserve or deposit" |
| Privacy (partial) | Bidders are pseudonymous, and revealed bids are public | Participants appear only as addresses. A bid stays hidden until its owner reveals it, then it becomes public, even if it loses. | `security.test.ts`: "privacy: bidders are addresses, and a losing bid becomes public after reveal" |
| Collusion resistance | The four guarantees defined below | See the next section. | See the next section. |

## Collusion resistance

Collusion resistance has a precise and limited meaning in SealBid.

| Guarantee | Meaning | Mechanism | Tests that demonstrate it |
|---|---|---|---|
| 1. No early visibility | No party can read a bid from the chain before that bidder's own reveal transaction. This includes the seller, miners or validators, and other bidders. | Only a salted hash is on-chain during bidding. | `security.test.ts`: "collusion guarantee 1: no bid value is available before that bidder reveals"; "confidentiality: a commit exposes neither the bid in its data nor through its value" |
| 2. No copying or replaying | A bidder cannot copy or replay another bidder's commitment. | The hash binds the chain ID, contract address, auction ID and bidder address. | `attacks.test.ts`: "attack 2: copying another bidder's commitment and revealing their values fails"; "attack 3: reusing a commitment from auction 1 in auction 2 fails"; `security.test.ts`: "collusion guarantee 2: a commitment is bound to its bidder and auction"; "collusion guarantee 2: a commitment is bound to its contract deployment"; "collusion guarantee 2: a commitment is bound to its chain" |
| 3. No influence through ordering | A miner cannot decide a tie by ordering transactions. | Ties go to the lower address. | `attacks.test.ts`: "attack 10: two equal bids revealed in either order give the same winner, the lower address"; `security.test.ts`: "collusion guarantee 3: reveal order cannot change the recomputed tie winner" |
| 4. No silent manipulation by an auctioneer | No auctioneer can alter bids or the computed result, and anyone can recompute the winner from public events. | The contract has no administrator function, and results follow fixed rules. | `security.test.ts`: "collusion guarantee 4: the contract exposes no administrator function"; "verifiability: anyone can recompute the winner from public events" |

SealBid does **not** guarantee protection against:

- bidders agreeing on prices off-chain before they commit;
- a seller bidding through a second address;
- a miner censoring reveal transactions.

## Other protections

| Risk | Mechanism | Tests that demonstrate it |
|---|---|---|
| Re-entering a payment function | OpenZeppelin `ReentrancyGuard` on both ETH-sending functions, with state updated first | `attacks.test.ts`: "attack 9: a reentrancy attacker trying to re-enter withdrawRefund fails"; "attack 9b: a reentrancy attacker trying to re-enter withdrawProceeds fails" |
| Acting outside a phase | Time checks on each function, tested at T1, T1+1, T2 and T2+1 | `attacks.test.ts`: "attack 4: committing after T1, revealing before T1 and revealing after T2 all fail"; boundary tests in `auctionHouse.test.ts` |
| Wrong or repeated payments | Exact-value checks and one-time status flags | `attacks.test.ts`: "attack 5: a wrong deposit or a second deposit on overwrite fails"; "attack 6: a double reveal, refund, finalize or payment fails" |
| Refusing to reveal or pay | Non-revealers forfeit their deposit, and a winner who does not pay loses theirs | `attacks.test.ts`: "attack 8: a bidder who never revealed gets no refund and the seller can claim the deposit"; "attack 12: a winner who does not pay loses their deposit to the seller" |
| No acceptable bid | The auction ends with no winner and every valid revealer can be refunded | `attacks.test.ts`: "attack 14: with no bids above the reserve, nobody wins and every revealer is refunded" |

## Known limitations

- **No fund binding.** A fixed deposit does not prove that the winner can afford the bid. The base paper addresses this with one-time addresses and DECO, which are out of scope.
- **Revealed bids are public,** including losing bids.
- **Off-chain bid rigging** between bidders before they commit cannot be prevented by a commit-reveal scheme.
- **A miner could censor a reveal.** A longer reveal window lowers this risk but does not remove it.
- **A seller can bid from a second address.** The seller check stops only the obvious case. Forfeited and defaulted deposits go to the seller, so this can influence or effectively cancel an auction at little more than gas cost.
- **The engine runs outside the EVM.** Ethereum clients execute transactions sequentially, and SealBid cannot change that on Sepolia.
- **Item delivery is not verified.** The contract handles payment only, and the seller can withdraw proceeds without proving delivery.
- **Tie-breaking favours low addresses.** A bidder can generate addresses in advance to improve their chance in a tie.
- **Selective non-reveal is possible.** A bidder can watch earlier reveals and choose not to reveal, at the cost of the deposit.
- **Salts must stay secret and available.** A leaked salt makes a bid guessable, and a lost salt means the bid cannot be revealed.
