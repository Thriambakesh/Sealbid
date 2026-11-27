# SealBid study guide

Use this to prepare for questions on three topics: how SealBid works on the blockchain, how concurrency was added, and the reference papers. Each section explains what happens, where it happens in the code, and why it was done that way. The storage layout and gas figures were checked against the running contract, and the paper summaries against the papers themselves.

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

The papers were downloaded from arXiv and the authors' websites into `papers/`, which git ignores. The figures below were checked against those copies. The version read is named for each paper, and journal versions can differ slightly, so give the version when you quote a number.

### 3.1 Chin, Emura, Sato and Omote: the base paper

*A Sealed-bid Auction with Fund Binding: Preventing Maximum Bidding Price Leakage.* Version read: arXiv 2207.10823v2 (December 2023). Published in IEICE Transactions on Information and Systems, vol. E107-D, no. 5, pp. 615–624 (2024). An extended abstract appeared at IEEE Blockchain 2022, pp. 398–405.

**The problem.** A sealed-bid auction must stop "false bidding", where someone bids money they do not have. The paper describes two existing fixes:
- **Small deposit** (Galal and Youssef; Li et al.). A deposit is taken and confiscated if the bid turns out false. The paper says this is weak, because some bidders will not care about a small penalty.
- **Simple deposit method.** Each bidder deposits at least their bid. This guarantees the money exists ("fund binding"), but deposits are public, so the largest deposit reveals an upper bound on the highest bid. The paper calls this "maximum bidding price leakage".

**Their protocol** provides fund binding and keeps the maximum bid hidden:
- **One-time addresses.** The bidder computes an address with `CREATE2` from a salt (auction ID, bidder address and a random value), the fund-binding contract's bytecode and the auction contract's address. The bidder sends the bid amount there from a different account. The paper assumes this transfer looks like any ordinary Ethereum transfer, so nobody can find it.
- **Commitment.** `SHA256(bid ∥ random)`. SHA-256 is chosen because the EVM has it built in (a precompile), which keeps gas low.
- **DECO.** The bidder proves to an oracle, in zero knowledge and over a TLS connection to Etherscan, that the one-time address holds exactly the committed bid. The oracle signs the bid ID, and the contract checks that signature.
- **Reveal.** The bidder sends the salt and decommitment. The contract deploys the fund-binding contract at the one-time address, which moves the funds to the auction contract. It then opens the commitment, keeps the highest bid and refunds lower ones straight away.
- **Assumptions.** All bidders reveal, because unrevealed funds stay locked. Parties are semi-honest. Ties are not considered. The seller finalizes.

**Results.** Gas price was taken as 39 gwei and ETH as 1,900 USD (1 June 2023).

| Table | Operation | Gas |
|---|---|---:|
| I (their protocol) | Send funds / commit / prove / reveal | 21,000 / 68,903 / 52,755 / 122,546 |
| II (their protocol) | Start auction / finalize | 166,510 / 40,312 |
| **III (simple deposit)** | **Commit / reveal** | **110,928 / 83,119** |
| IV (open bid) | Bid | 71,137 |

Their protocol costs 265,204 gas per bidder in total, which is 194,047 more than the simple-deposit method. They built the simple-deposit baseline by changing their own contract as little as possible. Table V counts how many fresh addresses a one-time address could hide among. For example, 10,229 addresses received 0.1 to 0.5 ETH for the first time during one week in May 2023.

**How SealBid relates:**
- **The same core idea.** SealBid also uses a commit-reveal scheme with a SHA-256 hash. It binds more into the hash (chain, contract, auction and bidder) and uses `abi.encode`.
- **A different deposit approach.** SealBid's small fixed deposit is the **small-deposit** approach the paper criticizes, not its simple-deposit method. Everyone deposits the same amount, so the maximum bid stays hidden, but there is no fund binding. That is exactly the trade-off the paper describes. SealBid's answer to false bidding is that a winner who does not pay loses the deposit (`declareDefault`).
- **What the gas comparison means.** It compares SealBid's commit and reveal with Table III's commit and reveal. The operations are equivalent, but the deposit mechanisms differ.
- **What SealBid adds:** a tie rule, forfeits for bidders who never reveal, a payment window and pull payments.

### 3.2 ZeroAuction (Zhang, Yeo, Estrada-Galinanes and Ford, WTSC 2024)

*ZeroAuction: Zero-Deposit Sealed-bid Auction via Delayed Execution.* Version read: the WTSC 2024 PDF on the authors' website, also available as IACR ePrint 2024/189.

**The deposit-based baseline (Algorithm 1).** A standard commit-reveal auction with deposit d, where every bid must be at most d. A footnote notes that if bids may exceed the deposit, a bidder can refuse to pay and lose only the deposit.

**Drawbacks of deposits, labelled (a) to (h):**
- (a) Two rounds of interaction.
- (b) Storing every commitment.
- (c) A financial barrier, even for small bids.
- (d) Deposits held by the contract are at risk, as in the DAO attack.
- (e) The deposit is hard to set.
- (f) Bidders can refuse to reveal.
- (g) Reveals can be censored or lost to congestion.
- (h) Locked funds limit how many auctions someone can join.

**Their idea: delayed execution.**
- The blockchain only accepts encrypted transactions, and decrypts and executes them after T blocks. If T equals the confirmation time already needed for finality, such as Ethereum's 64 blocks, delayed execution adds no latency.
- A bidder sends one `Bid` transaction, with no deposit and no separate reveal. Threshold encryption, where t of n nodes must cooperate to decrypt, is argued to be the most practical implementation.
- Properties: hiding, a weak form of binding, guaranteed revealing, and non-malleability using encrypt-then-MAC.
- The price: the bidding period cannot be longer than T, and the blockchain itself must change.
- The paper gives a design and proofs, with no implementation or benchmarks.

**How SealBid relates:**
- SealBid is the deposit-based commit-reveal design that ZeroAuction critiques.
- SealBid allows bids above the deposit, which is the footnote's case. A winner who refuses to pay loses the deposit through `declareDefault`.
- SealBid accepts drawbacks (a), (b), (c), (f) and (g), and documents (f) and (g) as limitations.
- ZeroAuction could not be built here, because it needs a change to the blockchain itself, which Sepolia does not offer.

### 3.3 OptSmart (Anjana, Kumari, Peri, Rathor and Somani)

Two versions:
- *An Efficient Framework for Optimistic Concurrent Execution of Smart Contracts.* PDP 2019, arXiv 1809.01326.
- *OptSmart: A Space Efficient Optimistic Concurrent Execution of Smart Contracts.* The journal version, arXiv 2102.04875.

**How it works:**
- **Concurrent miner.** The miner runs a block's transactions, which the paper calls atomic units, concurrently using optimistic software transactional memory (STM). Two STM protocols are used. BTO keeps one version per object and uses timestamps. MVTO keeps several versions, which reduces aborts. An aborted transaction is retried until it commits.
- **Opacity.** This is the correctness guarantee, and it is stronger than serializability. Even a transaction that later aborts only ever sees consistent values, which rules out crashes, divide-by-zero errors and infinite loops caused by inconsistent reads.
- **Block graph.** The miner builds a graph of which transactions conflict, concurrently and without locks, using the timestamps. It stores the graph in the block alongside the final state.
- **Concurrent validator.** Validators re-execute the block using the graph. Threads claim transactions with no unfinished predecessors, which is the "decentralized" validator. The alternative is a "fork-join" validator, from Dickerson et al. (PODC 2017), where a master thread hands out work. Conflicting transactions never run at the same time, so the validator needs no STM and always reaches the miner's final state. A block whose final state does not match is rejected.
- **Journal additions.** A "concurrent bin" runs independent transactions first, and the block graph is about 2.29 times smaller.

**Experiments (PDP 2019):**
- Contracts: C++ conversions of Simple Auction, Coin and Ballot from the Solidity documentation, plus a Mixed block of all three. The EVM cannot run threads, so they did not use it.
- Machine: 2-socket Intel Xeon E5-2690 v4 with 56 hardware threads, 32 GB of RAM, Ubuntu 16.04.
- Workloads: W1 varies atomic units from 50 to 400, with 50 threads and 40 shared objects. W2 varies threads from 10 to 60, with 400 atomic units. W3, in the appendix, varies shared objects from 10 to 60. Each point averages 10 runs.
- Results: average miner speedups of **3.6 times (BTO) and 3.7 times (MVTO)**, and decentralized validators of 40.8 times and 47.1 times. For Simple Auction on W1, the miners reached 4.6 times (BTO) and 5.2 times (MVTO).

**Journal version results.** Miners reached 4.49 times (BTO) and 5.21 times (MVTO), and validators 7.68 times and 8.60 times. The setup used 2,000 shared objects and W2 at 300 atomic units.

**How SealBid relates:**
- **The same approach, simplified.** The engine is an optimistic concurrent miner in the same spirit, with a simpler mechanism. It uses version checks under one global commit lock rather than a timestamp-based STM, and keeps one version per key, like BTO.
- **No opacity.** A SealBid transaction can read a mix of old and new values before it aborts. `occ.py` handles this by treating an error from out-of-date reads as a conflict and retrying. OptSmart's opacity prevents the problem in the first place.
- **No block graph or validator yet.** That is NEXT item 2.
- **Experiment design.** Experiments A and B follow W1 and W2: block sizes from 50 to 500, threads from 1 to 16, and 10 runs per point.
- **When quoting 3.6 times,** say it is the PDP 2019 BTO miner average. Explain the setup differences too: 56 hardware threads against 24, C++ against Python with the GIL, different contracts, and contention controlled by the number of shared objects rather than SealBid's hot-auction share.

### 3.4 Conthereum (Zareh Chahoki, Herlihy and Roveri, BRAINS 2025)

*Conthereum: Concurrent Ethereum Optimized Transaction Scheduling for Multi-Core Execution.* Version read: arXiv 2504.07280v3 (July 2025). Published at IEEE BRAINS 2025, DOI 10.1109/BRAINS67003.2025.11302903.

**How it works:**
- **Avoid conflicts rather than retry them.** Conthereum is pessimistic: it plans around conflicts before execution.
- **Conflict analysis.** Offline static analysis of contract code, using Slither, builds a list of function pairs that may conflict, through read-write, write-write or call conflicts. The method reports no false negatives.
- **Cost analysis.** Each transaction's execution time is estimated from its gas. A static estimate is refined with observed times.
- **The scheduler.** The problem is treated as a variant of Flexible Job Shop Scheduling. Transactions are placed on cores so that conflicting pairs never overlap. In attestor mode, when a validator checks a proposed block, conflicting pairs must also keep their original order. The goal is the shortest total time, optionally weighed against energy.
- **A fast algorithm.** Constraint programming with OR-Tools and a genetic algorithm were far too slow, taking 7 to 150 seconds to schedule. Their greedy heuristic sorts transactions, for example most-conflicting first, then places each on the least-loaded core. It runs in O(n²) and takes 0.03 to 0.3 ms.

**Experiments:**
- Blocks of 50 to 200 transactions, with conflict rates of 15, 25, 35 and 45%, taken from Saraph and Herlihy's study of real Ethereum transactions. Cores range from 1 to 32. Each point averages three seeds.
- Most runs used a laptop with an Intel i5-1135G7. The paper calls it 8-core, but Intel lists this chip as 4 cores and 8 threads.
- **The speedups come from the scheduler's own plan:** estimated serial time divided by the planned parallel time. The paper lists integration with the EVM as future work.
- Table II at 8 cores: proposer speedup falls from **7.08 at 15% conflict to 3.25 at 45%**, and attestor speedup from **4.73 to 2.72**. Averaged over conflict levels, the 8-core figures are 4.88 (proposer) and 3.59 (attestor).
- The paper claims near-linear speedup up to 8 cores, falling with more conflict. It compares itself with other papers' published figures (Dickerson et al., Saraph and Herlihy, Block-STM), not with reruns.

**How SealBid relates:**
- **The opposite approach.** Conthereum plans around conflicts in advance. Our OCC detects them while running and retries.
- **Why experiment C barely dropped.** Static analysis would mark every reveal in the same auction as conflicting, because each reads `highestBid` and might write it, so Conthereum would schedule them one after another. Our OCC lets most of them through, because only reveals that take the lead actually write.
- **Comparing the numbers.** "Near-linear on 8 cores" holds mainly at low conflict and in proposer mode. Their 8-core attestor speedups of 2.72 to 4.73 are close to our 3.5 to 3.7.
- **Planned versus measured.** Conthereum's speedups are planned from estimates, while ours are measured. Neither runs inside a real EVM.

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
| What is the difference between the small-deposit and simple-deposit methods, and which does SealBid use? | 3.1 |
| Where exactly do the 110,928 and 83,119 gas figures come from? | 3.1 |
| Why couldn't you build ZeroAuction's design on Sepolia? | 3.2 |
| What is opacity, and does your OCC executor provide it? | 3.3 |
| What did OptSmart's experiments vary, and on what hardware? | 3.3 |
| How would Conthereum schedule SealBid's reveals, and why would it get less parallelism here? | 3.4 |
| Are Conthereum's speedups measured or planned? | 3.4 |

`docs/VIVA-NOTES.md` has short answers to more questions.
