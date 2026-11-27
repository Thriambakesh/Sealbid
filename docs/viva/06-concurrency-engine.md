# 6. The concurrency engine

The engine is in `engine/`, written in plain Python 3.12 with only pytest and matplotlib as extra packages. It executes blocks of SealBid transactions serially and in parallel, and compares the two. Read `05-concurrency-foundations.md` first if read sets, OCC or Amdahl's law are unfamiliar.

## The problem

An Ethereum block holds many transactions, and every client executes them one at a time, in order. That keeps every node in agreement, but leaves a multi-core computer mostly idle. Many transactions in a block do not touch the same data, so they could run at the same time. The course asked us to execute a block's transactions concurrently and measure the gain.

You cannot change how Ethereum or Sepolia execute blocks. So the engine is a separate Python program that executes blocks of SealBid transactions, serially and concurrently, and compares the two. This mirrors what OptSmart proposes for miners.

## The pieces (`engine/sealbid_engine/`)

| File | Role |
|---|---|
| `state.py` | `State`: the contract's storage as key → (value, version). `TxView`: one transaction's window onto it |
| `contract.py` | A Python copy of every contract rule, with the same storage keys and custom error names |
| `workload.py` | Builds a seeded block of auction transactions with a chosen size and conflict share |
| `work.py` | Simulated execution time: hashing a 64 KB buffer, calibrated to about 1 ms per transaction |
| `serial.py` | The baseline: run transactions one at a time |
| `occ.py` | The concurrent executor: optimistic concurrency control |

**Storage keys mirror the contract.** `("auction", 1, "highest_bid")` is the Python version of `auctions[1].highestBid`, and `("bid", 1, bidder, "revealed")` is `bids[1][bidder].revealed`. Both test suites check the same rules. The Python commitment hash matches the Solidity one byte for byte (`engine/tests/test_contract.py`).

## The workload

`workload.py` builds a block from a seed, so every run can be reproduced exactly:

- **Auctions are created before the block starts.** Otherwise every creation would update the shared auction counter, which would add conflicts the experiments are not about.
- **Each bidder sends three transactions:** commit, reveal, then either pay (if they win) or a refund request. Each auction also has one finalize. So an auction with k bidders adds 3k + 1 transactions.
- **Conflict percentage** is the share of the block's transactions aimed at one shared "hot" auction. All other transactions go to separate auctions with 4 bidders each.
- **10% of reveals use the wrong salt,** so they revert with `InvalidReveal`, and those bidders' refund requests revert with `NotRevealed`. Failed transactions still count, because their reads matter.
- **Four phases run in order:** commits, reveals, finalizes, then payments and refunds. A refund needs the auction to be finalized first, which is why finalize gets its own phase.
- **Exact sizes vary slightly.** A request for 50 transactions gives 49, because auctions come in sizes of 3k + 1. The CSVs record the real counts and conflict shares.

## Read sets, write sets and versions

Every key has a version number that rises by 1 each time the key is written. A transaction never touches `State` directly. It runs through a `TxView`:

- **`read(key)`** returns the value and records the version it saw in the transaction's **read set**.
- **`write(key, value)`** stores the value in the transaction's **write set**, which is not yet visible to anyone else.
- **A revert** clears the write set, so the transaction changes nothing, but its read set still counts. A failed check depended on the values it read.

## The OCC algorithm (`occ.py`)

For each phase:

1. Put the phase's transactions in a queue, and start N worker threads.
2. Each worker takes a transaction and **executes it optimistically**, as if no other transaction were running.
3. To commit, the worker takes **one global commit lock** and **validates**: is every version in its read set still current?
4. **If yes,** it applies its write set (which raises those keys' versions), records its position in the commit order, and releases the lock.
5. **If no,** another transaction committed a change to something it read, so its result may be wrong. It counts an **abort**, releases the lock, and runs the transaction again from step 2.

Phases (commits, reveals, finalizes, then payments and refunds) run one after another, because each depends on the one before, like real auction deadlines. Transactions inside a phase run in parallel.

## The worker loop in code

This is the heart of `occ.py`, slightly shortened. Each of the N threads runs it:

```python
while True:
    tx = tasks.get_nowait()            # take the next transaction; stop when the queue is empty
    while True:
        view = TxView(state)           # fresh read set and write set
        result = execute(view, tx)     # run it optimistically: work, contract logic, work
        with state.commit_lock:        # one transaction validates and commits at a time
            if state.unchanged_since(view.reads):   # is every version it read still current?
                state.apply(view.writes)            # yes: make the writes visible, bump versions
                order.append(tx.index)              # remember the commit order
                results[tx.index] = result
                break                               # done, take the next transaction
            aborts += 1                             # no: something changed, run it again
```

The real code also handles one more case. If a transaction raises an unexpected Python error, the worker checks its read set. If any version changed, the error came from reading out-of-date values, so it counts an abort and retries. If nothing changed, the error is a real bug, so it is raised. This replaces the opacity that OptSmart's STM provides.

## A worked conflict

Two reveals for the same auction run at once. Alice bids 3 ETH and Bob bids 2 ETH, and there is no highest bid yet.

1. Both read `highest_bid` and see the value 0 at version 1.
2. Alice finishes first. Her reveal is the new highest, so her write set includes `highest_bid = 3 ETH`. She validates (version 1 is still current) and commits. `highest_bid` is now 3 ETH at version 2.
3. Bob's transaction also computed "2 > 0, so I am the highest". That is now wrong. At validation he finds he read version 1, but the current version is 2, so he aborts.
4. Bob runs again, reads 3 ETH at version 2, finds 2 < 3 so he writes nothing to the highest bid, validates and commits.

The final result is the same as running Alice then Bob serially, which is exactly the guarantee.

## Why the result is always correct

A transaction commits only if everything it read is still current at the moment it holds the lock. So its result is exactly what it would have produced if it had run alone at that moment. Each transaction therefore behaves as if the block ran one transaction at a time, in commit order. This property is called serializability.

`engine/tests/test_occ.py` checks it directly. For 12 seeds at 1, 2, 4, 8 and 16 threads, it runs a block with OCC, then replays it serially in OCC's commit order. It requires the same state hash (SHA-256 of all storage) and the same result for every transaction. A separate test proves conflicts and aborts really occurred, so the check is not passing trivially. `bench.py` runs the same check on every benchmark run.

## Simulated work and Python's GIL

The Python contract logic takes only microseconds, while real EVM execution takes longer. So each transaction also hashes a 64 KB buffer, about 36 times, to take roughly 1 ms, with 1.5 times as much for reveals. Python's GIL normally lets only one thread run Python code at a time, but `hashlib` releases it for large inputs, so threads really hash in parallel.

Half the work runs before the contract logic and half after it. Real execution reads storage throughout a transaction, which leaves a gap between reading and committing. The first version did all the work first, and conflicts almost never happened, because that gap was only a few microseconds. Splitting the work made the model realistic.

## The experiments and what they showed

Each data point is the mean of 10 runs, with a new block each time. Full tables are in `docs/results/RESULTS.md`.

- **A, block size, at 25% conflict and 8 threads.** Speedup rose from 2.60 times at 49 transactions to 4.18 times at 498. Small blocks gain less because each phase must wait for its slowest transaction, and small phases leave threads idle.
- **B, thread count, at 100 transactions.** 1 thread: 0.98 times, which is OCC's overhead. 2 threads: 1.88. 4: 3.04. 8: 3.62. 16: 3.07, with aborts rising from 8.9 to 15.8 per block. Likely causes are more conflicts, Python code holding the GIL, and the laptop's mix of faster and slower cores.
- **C, conflict, at 100 transactions and 8 threads.** Speedup only fell from 3.69 to 3.48 times as the hot-auction share went from 10% to 90%, while aborts went from 8.4 to 20.

**Why C fell so little** (`docs/results/engine/conflict_analysis.csv`):
- No commit or finalize ever aborted. Almost every abort was in the reveal phase.
- At 90% conflict, the hot auction had 29 reveals, but only 3.9 became the new highest bid.
- A reveal reads the shared highest-bid keys, but only writes them when it takes the lead. Only those writes force other reveals to abort.

So the Amdahl estimate, which assumed every hot-auction transaction runs serially, was too pessimistic. Measured speedup beat it from 25% conflict onwards.

## What the engine does and does not show

- **It shows** that, for SealBid's transactions, OCC gives exactly the same result as serial execution, and runs 2.6 to 4.2 times faster with 8 threads.
- **It does not show** a speedup on Ethereum. The engine runs outside the EVM, with simulated work.
- **Not built yet:** the block graph and concurrent validator, the other half of OptSmart's design. This is NEXT item 2.

## Running it yourself

From the `engine` folder:

```powershell
.venv\Scripts\python -m pytest
```

```powershell
.venv\Scripts\python bench.py --quick
```

```powershell
.venv\Scripts\python analyze_conflicts.py
```

- The first runs the 27 engine tests, including the correctness test.
- The second is a short benchmark, written to `engine/.bench-quick/`. Without `--quick`, it runs the full experiments in a few minutes and rewrites `docs/results/engine/`.
- The third shows which phases the aborts come from.

Full results, with standard deviations, are in `docs/results/RESULTS.md`.
