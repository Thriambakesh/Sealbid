# 5. Concurrency foundations from scratch

This document explains the concurrency ideas behind the engine and the papers, assuming no prior knowledge.

## 5.1 Serial vs parallel

- **Serial execution** does one task after another.
- **Parallel execution** does several tasks at the same time, on different processor cores.
- A **thread** is one sequence of instructions. A program can run many threads, and the operating system spreads them across cores.

Some processors run two threads per core ("hyper-threading"). The laptop used here, an Intel i7-14650HX, has 16 cores and 24 logical processors, and mixes faster and slower core types.

## 5.2 Why blockchains execute transactions serially

Every node must reach exactly the same state after a block. The simplest way to guarantee that is for every node to run the block's transactions **one at a time, in the order the block lists them.** It is safe, but a 16-core computer then uses only one core for execution.

Running transactions in parallel is only safe if the result is the same as some serial order, and every node agrees on that result. Making that true is the whole challenge.

## 5.3 Shared state and race conditions

Two transactions that touch **different** data can run in parallel safely. Two that touch the **same** data can interfere.

**A classic lost update.** Two threads each add 1 to a counter that starts at 5:

| Step | Thread A | Thread B | Counter |
|---|---|---|---|
| 1 | Reads 5 | | 5 |
| 2 | | Reads 5 | 5 |
| 3 | Writes 6 | | 6 |
| 4 | | Writes 6 | 6 |

The answer should be 7. This is a **race condition**: the result depends on timing.

In SealBid, the shared data that matters is each auction's **highest bid**. Two reveals for the same auction both read it, and may both want to write it.

## 5.4 Conflicts

Two transactions **conflict** if they access the same data and at least one of them writes it:

| Kind | Meaning | Problem it causes |
|---|---|---|
| Read-write | One reads x, and the other then writes x | The reader may act on an old value |
| Write-read | One writes x, and the other then reads x | The order decides what the reader sees |
| Write-write | Both write x | One write can be lost |

Two transactions that only **read** the same data never conflict.

## 5.5 Serializability

A parallel execution is **serializable** if its result equals running the same transactions one at a time in **some** order. This is the standard correctness rule in databases (Papadimitriou, 1979), and both OptSmart and SealBid's engine aim for it.

**Conflict serializability** is a stricter version that is easy to check. Draw an edge from T1 to T2 whenever T1 accessed some data before T2 did, in a conflicting way. If this **conflict graph** has no cycles, the execution is serializable, and the graph gives the order.

## 5.6 Two ways to control concurrency

**Pessimistic: locks.** A transaction locks data before touching it, and others wait. Two-phase locking (2PL) is the classic version, where a transaction takes all its locks before releasing any. It is safe, but transactions wait even when they would not really clash, and two transactions waiting for each other's locks can **deadlock**.

**Optimistic: optimistic concurrency control (OCC).** Kung and Robinson introduced it in 1981, on the idea that conflicts are rare, so you need not wait in advance:

1. **Read and execute** freely, recording what you read and keeping your writes private.
2. **Validate:** check whether anything you read has changed since you read it.
3. **Commit** your writes if nothing changed. Otherwise **abort**, and run the transaction again.

OCC wins when conflicts are rare, because nobody waits. It loses when conflicts are common, because aborted work is wasted. SealBid's engine uses this approach, with version numbers on every key and one global lock that is held only for the moment of validation and commit.

## 5.7 Software transactional memory (STM)

**STM** (Shavit and Touitou, 1995) applies database-style transactions to shared memory in ordinary programs. OptSmart uses two timestamp-based STM protocols:

- **BTO (Basic Timestamp Ordering).** Every transaction gets a timestamp, and conflicting operations must happen in timestamp order. A transaction that would break the order aborts. It keeps one version of each object.
- **MVTO (Multi-Version Timestamp Ordering).** It keeps several versions of each object, so a reader can often still read the version its timestamp needs instead of aborting. That means fewer aborts, especially for workloads that mostly read.

**Opacity** (Guerraoui and Kapalka, 2008) is a correctness rule stronger than serializability. **Even a transaction that later aborts must only ever see consistent data.** Without opacity, a transaction might read half-old and half-new values, and crash, divide by zero or loop forever before it gets the chance to abort. OptSmart's STMs provide opacity. SealBid's engine does not. Instead, it catches such errors and retries, because any transaction that read inconsistent values would fail validation anyway.

## 5.8 Planning ahead instead: deterministic scheduling

A third approach avoids conflicts altogether by **planning**:

1. Find which transactions **might** conflict before running them. Conthereum does this with static analysis of contract code.
2. Build a **schedule** that never runs two possibly-conflicting transactions at the same time.
3. Run the schedule. Nothing ever aborts.

The cost is caution. Static analysis must assume a conflict whenever one is **possible**, even if it never actually happens at run time, so it can serialize transactions that OCC would have run in parallel.

## 5.9 Miners, validators and the block graph

In a blockchain, a block is executed twice:
- by the **miner** or proposer, who builds it;
- by every **validator**, who checks it.

If the miner runs transactions in parallel and the validator also runs them in parallel, the validator might happen to execute two conflicting transactions in the other order and reach a different state. It would then wrongly reject a valid block.

Dickerson et al. (PODC 2017) proposed a fix that OptSmart builds on. The miner records which transactions conflicted, as a **block graph**, and stores it in the block. The validator then runs, in parallel, only transactions with no unfinished predecessors in the graph. It needs no locks or STM, never aborts, and always reaches the miner's state. SealBid's engine does not build this graph yet. That is NEXT item 2 in the project brief.

## 5.10 Measuring parallel performance

| Measure | Formula | Meaning |
|---|---|---|
| Throughput | Transactions ÷ seconds | How much work gets done per second |
| Speedup | Serial time ÷ parallel time | How many times faster parallel is, on the same block |
| Abort rate | Aborts ÷ transactions | How much work was wasted and redone |
| Efficiency | Speedup ÷ threads | How well each thread is used |

**Amdahl's law.** If a fraction s of the work must run serially, the best possible speedup with N threads is:

    speedup = 1 / (s + (1 − s) / N)

For example, with s = 0.25 and N = 8, the speedup is 1 / (0.25 + 0.094), which is 2.91. Even with infinitely many threads it can never exceed 1/s, which is 4 here. Experiment C draws this "Amdahl estimate", treating every hot-auction transaction as serial. The measured speedup beat it, because that assumption was too pessimistic for SealBid.

## 5.11 Python specifics

- **The GIL.** Python's Global Interpreter Lock lets only one thread run Python code at a time. Pure-Python work does not speed up with threads.
- **Hashing releases the GIL.** Some library code, including `hashlib` for large inputs, releases it, so threads really run in parallel while hashing. The engine's simulated work is SHA-256 hashing of a 64 KB buffer for this reason.
- **Why threads and not processes.** Separate processes would avoid the GIL, but they do not share memory, and OCC needs every transaction to see one shared state and one commit lock.
- **The consequence.** The engine's contract logic, which is Python, still runs one thread at a time. This is one reason the speedup stays below linear.

## Glossary

| Term | Meaning |
|---|---|
| Abort | Discarding a transaction's result and running it again |
| Atomic unit | OptSmart's name for one smart contract transaction |
| Block graph | A record of which transactions in a block conflict, used by validators |
| Commit | Making a transaction's writes visible to everyone |
| Conflict | Two transactions accessing the same data, at least one of them writing |
| Hot spot | Data that many transactions want, such as one busy auction's highest bid |
| Makespan | Total time from the start of the first task to the end of the last |
| Read set | The keys a transaction read, with the version of each |
| Serializable | Equivalent to some one-at-a-time order |
| Version | A counter on a key that rises every time the key is written |
| Write set | The values a transaction wants to store, kept private until it commits |
