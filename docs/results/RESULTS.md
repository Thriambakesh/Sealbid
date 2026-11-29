# Concurrency engine results

Every number here comes from a CSV in `docs/results/engine/`. The benchmark was run with `.venv\Scripts\python bench.py` and the conflict analysis with `.venv\Scripts\python analyze_conflicts.py`, both from the `engine` folder, on 2026-11-25. Means are given with standard deviations, written as mean ± standard deviation.

## Setup

| Item | Value |
|---|---|
| Machine | Intel Core i7-14650HX, 16 physical cores and 24 logical processors, Windows 11 (`setup.json`) |
| Python | 3.12.10, using threads |
| Work per transaction | 36 SHA-256 hashes of a 64 KB buffer, calibrated at start-up to about 1 ms. Reveals do 1.5 times as much. |
| Block structure | Four phases in order: commits, reveals, finalizes, then payments and refunds. Transactions within a phase run in parallel. |
| Conflict definition | The share of a block's transactions aimed at one shared "hot" auction. The other transactions go to separate auctions with 4 bidders each. |
| Other workload settings | 10% of reveals use the wrong salt, so they revert, and so do those bidders' refunds |
| Runs per point | 10, each with a new seed and therefore a new block. The pilot used 3 runs. |
| Thread count for A and C | 8, chosen by the pilot (`pilot.csv`): 8 threads gave a 4.83 ± 0.17 speedup and 16 threads gave 3.69 ± 0.45 |
| Correctness | Every OCC run was replayed serially in its commit order, and its state hash and per-transaction results matched |

Throughput is transactions per second of execution time. Speedup is serial time divided by OCC time for the same block. Aborts count how many times a transaction had to run again.

The requested transaction counts of 50, 300, 400 and 500 produce blocks of 49, 298, 399 and 498 transactions, because each auction adds 3k + 1. The CSVs record the actual counts and conflict shares.

## Experiment A: block size (`experiment_a.csv`)

At 25% conflict with 8 threads:

| Transactions | Serial tx/s | OCC tx/s | Speedup | Aborts |
|---:|---:|---:|---:|---:|
| 49 | 687 ± 27 | 1,781 ± 97 | 2.60 ± 0.20 | 7.3 ± 2.1 |
| 100 | 666 ± 20 | 2,508 ± 201 | 3.77 ± 0.37 | 8.6 ± 1.8 |
| 298 | 646 ± 14 | 2,556 ± 195 | 3.96 ± 0.35 | 13.5 ± 4.0 |
| 399 | 665 ± 34 | 2,769 ± 118 | 4.18 ± 0.35 | 9.7 ± 3.0 |
| 498 | 657 ± 14 | 2,748 ± 211 | 4.18 ± 0.30 | 11.5 ± 4.6 |

Speedup grows with block size and levels off at about 4.2 from 399 transactions. Small blocks gain least because each phase waits for its slowest transaction before the next phase starts. With 49 transactions, the finalize phase holds only a few transactions, so most threads sit idle. Aborts stay roughly flat while blocks grow, so the abort rate falls from 0.149 to 0.023 per transaction.

## Experiment B: thread count (`experiment_b.csv`)

At 100 transactions and 25% conflict:

| Threads | Speedup | Aborts |
|---:|---:|---:|
| 1 | 0.98 ± 0.04 | 0.0 |
| 2 | 1.88 ± 0.11 | 1.5 ± 1.0 |
| 4 | 3.04 ± 0.23 | 4.4 ± 2.8 |
| 8 | 3.62 ± 0.24 | 8.9 ± 3.1 |
| 16 | 3.07 ± 0.21 | 15.8 ± 1.7 |

With one thread, OCC is about 2% slower than serial, which is the cost of the queue, version checks and lock. Speedup is close to linear up to 2 threads, then flattens. It peaks at 8 threads and falls at 16, while aborts roughly double from 8 to 16 threads. Three causes are likely, though the benchmark does not separate them:

- More threads running at once means more transactions read a value that another commits first.
- The contract logic is Python code that holds the GIL, so only the hashing truly runs in parallel.
- The i7-14650HX mixes faster and slower core types, so with 16 threads some work lands on slower cores.

## Experiment C: conflict (`experiment_c.csv`, `conflict_analysis.csv`)

At about 100 transactions with 8 threads:

| Hot-auction share | Speedup | Aborts | Amdahl estimate |
|---:|---:|---:|---:|
| 10.2% | 3.69 ± 0.31 | 8.4 ± 2.7 | 4.67 |
| 25.0% | 3.74 ± 0.19 | 8.9 ± 3.3 | 2.91 |
| 50.0% | 3.51 ± 0.23 | 13.4 ± 4.7 | 1.78 |
| 89.8% | 3.48 ± 0.45 | 20.0 ± 6.6 | 1.10 |

Aborts more than double from 10% to 90%, but speedup drops by only about 6%, from 3.69 to 3.48. The overlap of the standard deviations means the drop is small compared with run-to-run variation.

The "Amdahl estimate" assumes that every hot-auction transaction must run serially. Measured speedup beats it from 25% onwards, because that assumption does not hold for this contract. The conflict analysis (`conflict_analysis.csv`) shows why:

- **No commit or finalize ever aborted.** Commits write only the bidder's own keys, and there is one finalize per auction.
- **Almost every abort happened in the reveal phase,** 5.6 per block at 10% and 16.8 at 90%. Settlement added 1.4 to 3.1, when a refund read the auction status before the winner's payment changed it.
- **Few reveals write shared keys.** At 90% the hot auction had 29 reveals, but only 3.9 of them, in block order, became the new highest bid. A reveal reads the shared highest-bid keys but only writes them when it takes the lead, and only those writes make other reveals abort.
- **The separate auctions conflict too.** Their 4 reveals each compete for their own auction's highest bid, which is why reveal aborts are already 5.6 at 10%.

So speedup falls only slowly with the hot-auction share. Most hot-auction transactions do not write any key that another transaction reads.

## Comparison with the reference papers

The figures below were checked against the papers. Full summaries are in `docs/viva/07-papers.md`.

| | This engine | OptSmart (PDP 2019, arXiv 1809.01326) | Conthereum (BRAINS 2025, arXiv 2504.07280v3) |
|---|---|---|---|
| Approach | Optimistic: run, validate reads under one lock, retry on conflict | Optimistic STM miner (BTO, MVTO) plus a block graph for a concurrent validator | Pessimistic: static conflict analysis, then a schedule that never runs conflicting transactions together |
| Contracts | SealBid in Python, about 1 ms of simulated work each | Simple Auction, Coin, Ballot and a mix, converted to C++ | Transaction sets built from features of real Ethereum transactions |
| Machine | i7-14650HX laptop, 24 logical processors | 2-socket Xeon, 56 hardware threads | Laptop i5-1135G7, which the paper calls 8-core |
| Main result | 2.6 to 4.2 times serial with 8 threads depending on block size, measured | Average miner speedup of 3.6 times (BTO) and 3.7 times (MVTO), measured. The journal version reports 4.49 and 5.21 times. | At 8 cores, 3.25 to 7.08 times (proposer) and 2.72 to 4.73 times (attestor) as conflict falls from 45% to 15%, computed from the schedule |

- **OptSmart.** Our speedups are about the same size as OptSmart's PDP 2019 miner averages, and the experiment design is similar: varying transactions and threads, averaged over 10 runs. OptSmart runs C++ on 56 hardware threads, while ours runs Python, where the GIL limits parallelism, on a laptop. OptSmart also produces a block graph so validators can re-execute without aborts, which this engine does not yet do.
- **Conthereum.** Its "near-linear gains on 8 cores" hold mainly at low conflict in proposer mode. Its attestor speedups at 8 cores, between 2.72 and 4.73, are close to ours. Its speedups are calculated from the scheduler's plan using gas-based time estimates, while ours are measured. Neither runs inside a real EVM.
- **Why SealBid suits the optimistic approach.** Conthereum's static analysis would treat every reveal in an auction as conflicting with every other, because each reads, and may write, the highest bid, so it would run them one after another. OCC lets most reveals proceed, because only reveals that take the lead actually write. This is why speedup in experiment C barely fell.

## What the results do and do not show

- They show that, for SealBid's workload, OCC returns the same state as serial execution in commit order and runs about 2.6 to 4.2 times faster with 8 threads, depending on block size. This is validation on the tested blocks, not a proof for every execution.
- They do not show a speedup on Ethereum. Ethereum clients, including those on Sepolia, execute transactions one at a time, and the engine runs outside the EVM with simulated work.
- Absolute throughput depends on the simulated 1 ms of work per transaction. Serial throughput also varied between runs on this laptop: the pilot measured 805 serial transactions per second at 298 transactions, and experiment A measured 646 for the same block size later on. Speedup is the steadier measure because each run compares both executors on the same block, one straight after the other.

## Re-run with the completeness check (2026-11-29)

After review, `bench.py` and `run_occ` gained a check that every OCC run commits each transaction exactly once and has a result for each, and worker-thread errors are now raised in the main thread. The full benchmark was re-run with these checks into `docs/results/engine-recheck/`. Every run passed. The files in `docs/results/engine/` are the original 2026-11-25 run and are unchanged.

The laptop was in a slower state for the re-run: calibration measured 0.0390 ms per hash instead of 0.0274 ms. The values were lower. Speedup was still almost flat across the hot-auction share and fell at 16 threads, but in this re-run 4 threads (2.62) slightly beat 8 (2.48):

| | 2026-11-25 (`engine/`) | 2026-11-29 re-run (`engine-recheck/`) |
|---|---:|---:|
| Experiment A, 49 to 498 transactions | 2.60 to 4.18 | 1.93 to 3.15 |
| Experiment B, 8 threads | 3.62 | 2.48 |
| Experiment C, 10% to 90% share | 3.69 to 3.48 | 2.49 to 2.39 |

So the absolute speedups depend on machine conditions, while the main findings held: speedup barely falls as more transactions target one auction, and 16 threads is slower than 8.
