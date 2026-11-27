# Viva notes

## The parts in plain language

**The contract (`SealBidAuctionHouse.sol`).** One contract holds many auctions. During bidding, each bidder sends only a hash of their bid plus a fixed deposit, so nobody can read the bid. After bidding closes, each bidder reveals the bid and the secret salt, and the contract recomputes the hash to check it. The contract tracks the highest valid bid as reveals arrive, so finalizing needs no loop. Money only leaves the contract when people withdraw it themselves.

**The tests.** 130 tests cover every function, every custom error, the exact second each phase starts and ends, 14 named attacks, and each security property. A gas script measures each function from real transaction receipts.

**The web app.** React pages talk to the contract through wagmi and viem, and MetaMask signs transactions. When you commit, the browser creates a random salt, saves the bid and salt, and downloads a reveal key file. "Verify winner" recomputes the winner in the browser from the public reveal events and compares it with the contract.

**Sepolia.** The contract is deployed on the Sepolia test network, and one full auction ran there through the web app. Every transaction and its gas are listed in `docs/results/sepolia.md`.

**The concurrency engine.** A Python copy of the contract runs blocks of auction transactions. The serial executor runs them one at a time. The OCC executor runs them on several threads at once: each transaction records what it read, and at commit time it checks that nothing it read has changed. If something changed, it runs again. A test proves that the parallel result always equals running the transactions serially in the order they committed.

## Likely questions

**Why does the commitment need a salt?**
Bids are small, guessable numbers. Without a salt, anyone could hash 0.1, 0.2, 0.3 ETH and so on until a hash matched, and learn the bid. A random 32-byte salt makes guessing impossible in practice.

**Why is the deposit fixed?**
If each bidder chose their deposit, a large deposit would hint at a large bid and leak information. With the same deposit for everyone, the amount sent says nothing about the bid. The deposit also gives bidders a reason to reveal, because a bidder who never reveals loses it.

**Why do ties go to the lower address?**
That result does not depend on the order of transactions. With "first reveal wins", a miner could decide a tie by choosing which reveal goes first in a block. A fixed rule based on addresses gives the same winner whatever the order, which a test checks in both orders.

**Why does the hash include the chain, contract, auction and bidder?**
So that a commitment cannot be copied or reused. Another bidder copying your hash cannot reveal it, because the hash contains your address. The same hash cannot be replayed in another auction, another deployment or on another chain.

**Why `abi.encode` and not `abi.encodePacked`?**
`encodePacked` can give two different inputs the same encoding. `abi.encode` pads every value to 32 bytes, so different inputs always encode differently.

**Why `sha256` and not `keccak256`?**
`sha256` matches the base paper, which makes the comparison fair. `keccak256` would cost slightly less gas.

**How does the contract stop reentrancy?**
Both functions that send ETH use OpenZeppelin's `ReentrancyGuard`, and they update storage before sending ETH. A test uses an attacker contract that tries to call back in while being paid. The guard rejects the call, and the attacker receives exactly one refund.

**What does collusion resistance mean here?**
Four precise guarantees:
- Nobody can read a bid before its owner reveals it.
- A commitment cannot be copied or replayed.
- Transaction ordering cannot decide a tie.
- No auctioneer can change bids or the result, and anyone can recompute the winner.

It does not stop bidders agreeing on prices off-chain, a seller bidding from a second address, or a miner censoring reveals.

**What is the biggest weakness?**
A seller can bid through a second address. Forfeited and defaulted deposits go to the seller, so a seller can place a high fake bid, refuse to pay, and recover the deposit, effectively cancelling the auction for little more than gas. There is also no fund binding, so the deposit does not prove the winner can afford the bid.

**How does your gas compare with the base paper?**
The first commit uses 51,161 gas, compared with the paper's 110,928, which is 54% less. Reveals use 78,736 to 106,184 gas against the paper's 83,119. The most expensive reveal is the first eligible one, because it writes the running highest bid for the first time. That cost buys a `finalize` with no loop. The paper's contract was not rerun here, so this compares our measurements with its published figures.

**Why did Sepolia use more gas than the local tests?**
The local network simulates the `osaka` rules, and Sepolia priced operations that store new data much higher. Deployment used 7 times as much gas, and finalizing about 1.2 times as much. The exact cause has not been confirmed, so the two sets of figures are reported separately.

**What does the engine do, and what does it not prove?**
It proves that, for SealBid's transactions, optimistic parallel execution gives exactly the same result as serial execution and runs 2.6 to 4.2 times faster with 8 threads. It does not prove that Ethereum gets faster. Ethereum clients execute transactions one at a time, and the engine runs outside the EVM with simulated work of about 1 ms per transaction.

**What is a read set, and what is an abort?**
A read set is the list of storage keys a transaction read, with the version of each. At commit time, OCC checks whether every version is unchanged. If one changed, another transaction got there first, so this transaction's result may be wrong. It is discarded and run again, and that rerun is an abort.

**Why should speedup fall at high conflict, and why did it barely fall here?**
In general, more transactions touching the same data means more aborts and reruns, and conflicting work effectively runs one at a time, so speedup falls. In SealBid, aborts did more than double, from 8.4 to 20 per block. But speedup only fell from 3.69 to 3.48 times, because most transactions in a busy auction write nothing that others read. Commits write only the bidder's own keys. A reveal writes the shared highest bid only when it takes the lead: at 90% conflict, only 3.9 of 29 reveals in the busy auction did. So the "Amdahl estimate", which assumed every busy-auction transaction runs serially, was too pessimistic.

**Why were 8 threads faster than 16?**
At 16 threads aborts roughly doubled, from 8.9 to 15.8 per block. The contract logic is Python code that holds the GIL, so only the hashing runs truly in parallel. The laptop's processor also mixes faster and slower core types. Speedup peaked at 3.62 times with 8 threads, and fell to 3.07 at 16.

**How do your results compare with OptSmart and Conthereum?**
- **OptSmart, PDP 2019:** average miner speedups of 3.6 times (BTO) and 3.7 times (MVTO), measured with C++ contracts on a 56-thread Xeon. Ours is 3.5 to 4.2 times with 8 threads, which is a similar size, although the setups differ.
- **Conthereum:** plans a schedule from static conflict analysis and gas estimates, and computes its speedups from that plan. At 8 cores it reports 3.25 to 7.08 times in proposer mode and 2.72 to 4.73 times in attestor mode, depending on conflict. Its attestor range includes our figures.

**What is the difference between the small-deposit and simple-deposit methods?**
In the base paper, the simple-deposit method requires each bidder to deposit at least their bid. That guarantees the winner can pay, but the largest public deposit reveals an upper bound on the highest bid. A small deposit is taken from everyone, and can be lost for bad behaviour, but does not prove the bidder can pay. SealBid uses a small fixed deposit, so it hides the maximum bid but has no fund binding.

**Where do the paper's 110,928 and 83,119 gas figures come from?**
Table III of Chin et al., for commit and reveal under the simple-deposit method. The authors built that baseline by changing their own contract as little as possible. SealBid's first commit uses 51,161 gas and its reveals 78,736 to 106,184. The deposit mechanisms differ, so this compares equivalent operations, not identical designs.

**Does your OCC executor provide opacity, like OptSmart?**
No. A SealBid transaction can read a mix of old and new values before it aborts. The executor never commits such a transaction, because its read set fails validation. If the inconsistent values cause an error, `occ.py` treats it as a conflict and retries. OptSmart's STM provides opacity, so even aborting transactions see consistent values.

**Why does the engine run in phases?**
Commits must happen before reveals, reveals before finalize, and finalize before refunds. Running each phase in parallel and the phases in order keeps the block meaningful, like real auction deadlines.

**What did you change from the original specification?**
Ten refinements, all approved and listed in `DECISIONS.md`. For example, a bid must cover the deposit as well as the reserve to win, which stops the winner's payment from underflowing. Also, `claimForfeits` takes at most 100 addresses, so there is no unbounded loop.
