# 7. The reference papers

The four papers were downloaded from arXiv and the authors' websites into `papers/`, which git ignores because the papers are the authors' copyrighted work. Every figure here was checked against those copies. The version read is named for each paper. Journal versions can differ, so always say which version a number comes from.

## How to talk about a paper in the viva

For each paper, be ready to say five things in about two minutes:
1. **The problem** it solves.
2. **The idea:** how it works, in two or three sentences.
3. **The evidence:** what was implemented, on what setup, and the key result.
4. **Its limits.**
5. **How SealBid relates:** what was taken from it, and where SealBid differs and why.

Then open the PDF and find the table or figure behind each number you plan to quote. Examiners who know the paper will ask.

## The four papers side by side

| | Chin et al. (base paper) | ZeroAuction | OptSmart | Conthereum |
|---|---|---|---|---|
| Field | Sealed-bid auctions | Sealed-bid auctions | Parallel execution | Parallel execution |
| Problem | Deposits that cover the bid leak the maximum bid | Deposits and two rounds of interaction are costly | Miners and validators run transactions serially | Same, and optimistic methods suffer under conflict |
| Idea | One-time `CREATE2` addresses, plus DECO proofs that the funds exist | Encrypted transactions, executed after a fixed delay | Optimistic STM miner, plus a block graph for a concurrent validator | Static conflict analysis, plus a greedy schedule with no conflicts |
| Evidence | An Ethereum implementation with gas tables | Design and proofs, no implementation | C++ benchmarks on a 56-thread Xeon | Scheduling experiments on a laptop, with speedups from the schedule |
| What SealBid takes | Commit-reveal with SHA-256, and the gas baseline (Table III) | The reasoning for deposits, and their drawbacks | The optimistic miner idea, and the experiment design | The contrast case for experiment C |
| Where SealBid differs | Small fixed deposit, so no fund binding | Keeps the deposit and two rounds, because Sepolia cannot change | No STM, no opacity, no block graph yet | Detects conflicts at run time rather than planning ahead |

## Chin, Emura, Sato and Omote: the base paper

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

## ZeroAuction (Zhang, Yeo, Estrada-Galinanes and Ford, WTSC 2024)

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

## OptSmart (Anjana, Kumari, Peri, Rathor and Somani)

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

## Conthereum (Zareh Chahoki, Herlihy and Roveri, BRAINS 2025)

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
