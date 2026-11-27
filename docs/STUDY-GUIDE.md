# SealBid study guide

Use this to prepare for questions on three topics: how SealBid works on the blockchain, how concurrency was added, and the reference papers. Each section explains what happens, where it happens in the code, and why it was done that way. The storage layout and gas figures were checked against the running contract.

---

## Part 1: How SealBid works on the blockchain

### 1.1 The big picture

An Ethereum smart contract is a program stored at an address on the blockchain. Its code cannot change after deployment, and every node runs it identically. Nobody can change a function's result or skip its checks, so the contract can replace a trusted auctioneer.

SealBid is one contract, `SealBidAuctionHouse`, in `contracts/contracts/SealBidAuctionHouse.sol`. It holds every auction in storage, holds deposits and payments in ETH, and enforces the rules in its functions.

### 1.2 Following one bid from click to blockchain

1. **The browser creates a salt.** In `frontend/src/components/AuctionActions.tsx` (`CommitForm`), `crypto.getRandomValues` makes 32 random bytes. This is the browser's cryptographic random number generator, not `Math.random`.
2. **The browser computes the commitment.** `shared/commitment.ts` computes `sha256(abi.encode(chainId, contractAddress, auctionId, bidder, bidAmount, salt))` with viem. The same file is used by the tests, so the browser and the tests cannot drift apart.
3. **The bid and salt are saved first.** `frontend/src/lib/revealStorage.ts` stores the reveal key in localStorage under its commitment, and downloads it as a JSON file, before anything is sent.
4. **The app checks the call.** `frontend/src/hooks/useTransaction.ts` runs the call against the next block (`blockTag: "pending"`) without sending it. If the contract would revert, the app decodes the custom error into a readable message before MetaMask opens.
5. **MetaMask signs.** The transaction holds the contract address, the encoded call (`commitBid(auctionId, commitment)`), the deposit as `value`, and a gas limit. MetaMask signs it with the bidder's private key. The signature proves who sent it, which is where non-repudiation comes from.
6. **A node accepts it and a block includes it.** On Sepolia, a validator puts the transaction in a block about every 12 seconds. Locally, Hardhat mines a block every 2 seconds.
7. **Every node executes `commitBid`.** The EVM checks the rules in order and reverts with a custom error if one fails. Otherwise it stores the commitment and emits `BidCommitted`. A revert undoes every change, but the sender still pays for the gas used.
8. **The app sees the result.** It waits for the receipt, then reads the new state and events. The bid shows as "Sealed" because only the hash is on-chain.

The reveal works the same way. `revealBid(auctionId, bidAmount, salt)` recomputes the hash with `msg.sender`, and continues only if it matches the stored commitment.

### 1.3 Where the data lives (storage layout)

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

### 1.4 Why the gas numbers are what they are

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

### 1.5 Blockchain features each rule depends on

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

### 1.6 Safety mechanisms

- **Checks, effects, interactions.** `withdrawRefund` and `withdrawProceeds` check the rules, update storage, then send ETH. A malicious receiver calling back in would find the state already updated.
- **ReentrancyGuard.** A second guard on both functions that send ETH. Attack 9 tests it with `contracts/contracts/test/ReentrancyAttacker.sol`.
- **Pull payments.** The contract never loops over users to pay them. Each person withdraws their own money, so one address that rejects ETH cannot block anyone else.
- **Bounded loops.** The only loop is in `claimForfeits`, and it is limited to 100 addresses.

### 1.7 Deployment and networks

- **Local.** `npm run local:node` starts Hardhat's simulated chain with 20 funded test accounts. `npm run local:deploy` runs `contracts/scripts/deploy.ts` and `seed.ts`.
- **Sepolia.** A public test network with real nodes and free test ETH. `deploy.ts` signed the deployment with the key in `.env`. The address is in `contracts/deployments/sepolia.json`, and every transaction is in `docs/results/sepolia.md`.
- **RPC.** The app reads the chain through an RPC provider. Locally that is Hardhat, and on Sepolia it is Alchemy. MetaMask is only used to sign. The free Alchemy plan allows 10 blocks per log request, so `shared/logs.ts` fetches event history in 10-block pieces.

### 1.8 How the web app talks to the contract

- **ABI.** `shared/abi.ts` describes every function, event and error, so viem can encode calls and decode results. A test checks that it matches the compiled contract.
- **wagmi.** React hooks for connecting MetaMask (`useConnect`), reading the contract (`useReadContract`), and sending transactions (`useSendTransaction`).
- **viem.** The lower-level library that encodes calls, computes the commitment hash, decodes errors and fetches events.
- **Phase display.** `shared/phase.ts` follows the contract's `getPhase`, but uses the browser's clock, so the page updates the moment a deadline passes. A test compares the two.
- **Verify winner.** `shared/winner.ts` recomputes the winner from public `BidRevealed` events, using the contract's rule, then compares it with the contract. This is verifiability in practice.

---

## Part 2: How concurrency was added

### 2.1 The problem

An Ethereum block holds many transactions, and every client executes them one at a time, in order. That keeps every node in agreement, but leaves a multi-core computer mostly idle. Many transactions in a block do not touch the same data, so they could run at the same time. The course asked us to execute a block's transactions concurrently and measure the gain.

You cannot change how Ethereum or Sepolia execute blocks. So the engine is a separate Python program that executes blocks of SealBid transactions, serially and concurrently, and compares the two. This mirrors what OptSmart proposes for miners.

### 2.2 The pieces (`engine/sealbid_engine/`)

| File | Role |
|---|---|
| `state.py` | `State`: the contract's storage as key → (value, version). `TxView`: one transaction's window onto it |
| `contract.py` | A Python copy of every contract rule, with the same storage keys and custom error names |
| `workload.py` | Builds a seeded block of auction transactions with a chosen size and conflict share |
| `work.py` | Simulated execution time: hashing a 64 KB buffer, calibrated to about 1 ms per transaction |
| `serial.py` | The baseline: run transactions one at a time |
| `occ.py` | The concurrent executor: optimistic concurrency control |

**Storage keys mirror the contract.** `("auction", 1, "highest_bid")` is the Python version of `auctions[1].highestBid`, and `("bid", 1, bidder, "revealed")` is `bids[1][bidder].revealed`. Both test suites check the same rules. The Python commitment hash matches the Solidity one byte for byte (`engine/tests/test_contract.py`).

### 2.3 Read sets, write sets and versions

Every key has a version number that rises by 1 each time the key is written. A transaction never touches `State` directly. It runs through a `TxView`:

- **`read(key)`** returns the value and records the version it saw in the transaction's **read set**.
- **`write(key, value)`** stores the value in the transaction's **write set**, which is not yet visible to anyone else.
- **A revert** clears the write set, so the transaction changes nothing, but its read set still counts. A failed check depended on the values it read.

### 2.4 The OCC algorithm (`occ.py`)

For each phase:

1. Put the phase's transactions in a queue, and start N worker threads.
2. Each worker takes a transaction and **executes it optimistically**, as if no other transaction were running.
3. To commit, the worker takes **one global commit lock** and **validates**: is every version in its read set still current?
4. **If yes,** it applies its write set (which raises those keys' versions), records its position in the commit order, and releases the lock.
5. **If no,** another transaction committed a change to something it read, so its result may be wrong. It counts an **abort**, releases the lock, and runs the transaction again from step 2.

Phases (commits, reveals, finalizes, then payments and refunds) run one after another, because each depends on the one before, like real auction deadlines. Transactions inside a phase run in parallel.

### 2.5 A worked conflict

Two reveals for the same auction run at once. Alice bids 3 ETH and Bob bids 2 ETH, and there is no highest bid yet.

1. Both read `highest_bid` and see the value 0 at version 1.
2. Alice finishes first. Her reveal is the new highest, so her write set includes `highest_bid = 3 ETH`. She validates (version 1 is still current) and commits. `highest_bid` is now 3 ETH at version 2.
3. Bob's transaction also computed "2 > 0, so I am the highest". That is now wrong. At validation he finds he read version 1, but the current version is 2, so he aborts.
4. Bob runs again, reads 3 ETH at version 2, finds 2 < 3 so he writes nothing to the highest bid, validates and commits.

The final result is the same as running Alice then Bob serially, which is exactly the guarantee.

### 2.6 Why the result is always correct

A transaction commits only if everything it read is still current at the moment it holds the lock. So its result is exactly what it would have produced if it had run alone at that moment. Each transaction therefore behaves as if the block ran one transaction at a time, in commit order. This property is called serializability.

`engine/tests/test_occ.py` checks it directly. For 12 seeds at 1, 2, 4, 8 and 16 threads, it runs a block with OCC, then replays it serially in OCC's commit order. It requires the same state hash (SHA-256 of all storage) and the same result for every transaction. A separate test proves conflicts and aborts really occurred, so the check is not passing trivially. `bench.py` runs the same check on every benchmark run.

### 2.7 Simulated work and Python's GIL

The Python contract logic takes only microseconds, while real EVM execution takes longer. So each transaction also hashes a 64 KB buffer, about 36 times, to take roughly 1 ms, with 1.5 times as much for reveals. Python's GIL normally lets only one thread run Python code at a time, but `hashlib` releases it for large inputs, so threads really hash in parallel.

Half the work runs before the contract logic and half after it. Real execution reads storage throughout a transaction, which leaves a gap between reading and committing. The first version did all the work first, and conflicts almost never happened, because that gap was only a few microseconds. Splitting the work made the model realistic.

### 2.8 The experiments and what they showed

Each data point is the mean of 10 runs, with a new block each time. Full tables are in `docs/results/RESULTS.md`.

- **A, block size, at 25% conflict and 8 threads.** Speedup rose from 2.60 times at 49 transactions to 4.18 times at 498. Small blocks gain less because each phase must wait for its slowest transaction, and small phases leave threads idle.
- **B, thread count, at 100 transactions.** 1 thread: 0.98 times, which is OCC's overhead. 2 threads: 1.88. 4: 3.04. 8: 3.62. 16: 3.07, with aborts rising from 8.9 to 15.8 per block. Likely causes are more conflicts, Python code holding the GIL, and the laptop's mix of faster and slower cores.
- **C, conflict, at 100 transactions and 8 threads.** Speedup only fell from 3.69 to 3.48 times as the hot-auction share went from 10% to 90%, while aborts went from 8.4 to 20.

**Why C fell so little** (`docs/results/engine/conflict_analysis.csv`):
- No commit or finalize ever aborted. Almost every abort was in the reveal phase.
- At 90% conflict, the hot auction had 29 reveals, but only 3.9 became the new highest bid.
- A reveal reads the shared highest-bid keys, but only writes them when it takes the lead. Only those writes force other reveals to abort.

So the Amdahl estimate, which assumed every hot-auction transaction runs serially, was too pessimistic. Measured speedup beat it from 25% conflict onwards.

### 2.9 What the engine does and does not show

- **It shows** that, for SealBid's transactions, OCC gives exactly the same result as serial execution, and runs 2.6 to 4.2 times faster with 8 threads.
- **It does not show** a speedup on Ethereum. The engine runs outside the EVM, with simulated work.
- **Not built yet:** the block graph and concurrent validator, the other half of OptSmart's design. This is NEXT item 2.

---

## Part 3: The reference papers

**Important.** The figures quoted from these papers in the project documents come from the project brief, not from reading the papers. Confirm each one in the paper itself and note its table or figure: the 110,928 and 83,119 gas figures, OptSmart's 3.6 times average, and Conthereum's claims. Answer the questions below from the papers in your own words.

### Chin, Emura, Sato and Omote: the base paper

*A Sealed-Bid Auction with Fund Binding: Preventing Maximum Bidding Price Leakage* (IEICE Transactions 2024, extended from IEEE Blockchain 2022)

- What problem does "maximum bidding price leakage" describe, and how can a deposit leak a bid?
- What is fund binding, and how do one-time addresses and DECO provide it?
- What is their simple-deposit baseline, and how does it compare with SealBid's fixed deposit?
- Where do the 110,928 commit and 83,119 reveal gas figures come from: which table, which setup, which network or tool?
- Which of their security properties match SealBid's, and which does SealBid not provide?

**How it connects:** SealBid follows the simple-deposit baseline and uses `sha256` to match it. Fund binding is SealBid's first stated limitation.

### ZeroAuction (Zhang et al., WTSC 2024)

- Why do commit-reveal auctions need deposits?
- What drawbacks of deposits does the paper describe?
- How does ZeroAuction approach the problem differently?

**How it connects:** this explains SealBid's fixed deposit, and why non-revealers forfeit it.

### OptSmart (Anjana et al., Distributed and Parallel Databases 2022, preliminary version IEEE PDP 2019)

- How does their optimistic concurrent miner execute transactions, and how does it detect conflicts?
- What is the block graph, and what does an edge mean?
- How does the concurrent validator use the block graph to re-execute the block without aborts?
- How does a validator detect a dishonest miner's block?
- What did the experiments vary: contracts, threads, transactions, conflict? What hardware and language did they use?
- Where does the average miner speedup of about 3.6 times come from?

**How it connects:** `occ.py` is an optimistic concurrent miner in the same spirit. Experiments A and B vary transactions and threads, as OptSmart does. The block graph and validator are NEXT item 2. Be ready to explain the differences between OptSmart's implementation and ours.

### Conthereum (Zareh Chahoki et al., BRAINS 2025)

- How does it schedule transactions ahead of time instead of retrying them?
- How does it find conflicts before execution?
- Why does that hold up better than optimistic methods under high conflict?
- What did its experiments show on 8 cores?

**How it connects:** it is the alternative to OCC. Experiment C is where the two approaches differ most.

---

## Part 4: Practice questions

Answer these aloud without notes. The answer to each is in the section shown.

| Question | Section |
|---|---|
| Walk through exactly what happens when a bidder clicks "Commit sealed bid". | 1.2 |
| Where is a bid stored on-chain, and how would you find its slot? | 1.3 |
| Why is the first commit 19,217 gas more expensive than an overwrite, and why is the first eligible reveal 17,112 more than one that replaces the leader? | 1.4 |
| What stops someone copying a pending reveal transaction and winning with it? | 1.2, 1.5 |
| What happens to the ETH in each outcome: winner pays, winner defaults, loser, non-revealer? | 1.6 and `docs/DEMO.md` |
| Why does the contract never send ETH in a loop? | 1.6 |
| What is the difference between the local node, Sepolia and the RPC provider? | 1.7 |
| How does "Verify winner" work, and why can anyone trust it? | 1.8 |
| Why can't Ethereum itself run transactions in parallel today? | 2.1 |
| What exactly is in a read set, and why does a reverted transaction's read set still count? | 2.3 |
| Walk through what happens when two reveals conflict. | 2.5 |
| How do you know OCC gives the right answer? | 2.6 |
| Why did you need simulated work, and why split it in two? | 2.7 |
| Why was 8 threads faster than 16? | 2.8 |
| Why did speedup barely fall at 90% conflict? | 2.8 |
| What does OptSmart have that your engine does not? | 2.9, Part 3 |
| How does Conthereum's approach differ from yours, and when is it better? | Part 3 |
| What is fund binding, and why doesn't SealBid have it? | Part 3 |

`docs/VIVA-NOTES.md` has short answers to more questions.
