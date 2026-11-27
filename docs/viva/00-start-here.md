# Viva preparation: start here

This folder is everything you need to prepare for the SealBid viva, starting from zero. Examiners have been asking about three things in depth: how the project works on the blockchain, how concurrency was added, and the reference papers. The documents follow that order.

## Reading order

| # | Document | What it covers | Time |
|---|---|---|---|
| 1 | [01-blockchain-foundations.md](01-blockchain-foundations.md) | Hashes, signatures, transactions, blocks, Ethereum, gas, wallets, auctions and commit-reveal, from scratch | 2 hours |
| 2 | [02-sealbid-design.md](02-sealbid-design.md) | The auction rules, where the money goes, design decisions, security properties and limitations | 1.5 hours |
| 3 | [03-smart-contract.md](03-smart-contract.md) | The contract function by function, storage layout, gas, safety mechanisms and the tests | 2 hours |
| 4 | [04-web-app-and-networks.md](04-web-app-and-networks.md) | How the web app talks to the contract, reveal keys, the local node and the Sepolia deployment | 1.5 hours |
| 5 | [05-concurrency-foundations.md](05-concurrency-foundations.md) | Parallelism, race conditions, serializability, locks vs optimistic execution, STM, Amdahl's law and the GIL, from scratch | 2 hours |
| 6 | [06-concurrency-engine.md](06-concurrency-engine.md) | How the engine works, a worked conflict, why it is correct, the experiments and what they showed | 2 hours |
| 7 | [07-papers.md](07-papers.md) | The four reference papers: what each proposes, its experiments, and how SealBid compares | 3 hours |
| 8 | [08-question-bank.md](08-question-bank.md) | More than 90 likely questions with short answers, grouped by topic | Ongoing |
| 9 | [09-plain-english.md](09-plain-english.md) | The core ideas in simple terms with everyday comparisons, including where the chain is stored, how anyone verifies the winner, and what is and isn't decentralized | 1 hour, and again the night before |

The other project documents are useful alongside these: [SECURITY.md](../SECURITY.md) (each property with its test), [DEMO.md](../DEMO.md) (the click-by-click demo), [RESULTS.md](../results/RESULTS.md) (concurrency results), [gas.md](../results/gas.md) and [sepolia.md](../results/sepolia.md) (gas figures), and [DECISIONS.md](../../DECISIONS.md) (every design decision).

## A five-day plan

| Day | Study | Then practise |
|---|---|---|
| 1 | 09 Plain English first, then 01 Foundations and 05 Concurrency foundations | Explain a hash, a signature, a transaction, a race condition and Amdahl's law to each other without notes |
| 2 | 02 Design and 03 Smart contract | Trace one full auction on paper, including where every wei goes in each outcome |
| 3 | 04 Web app and 06 Engine | Run the local demo once. Explain the worked conflict in 06 on a whiteboard. |
| 4 | 07 Papers. Skim the real PDFs in `papers/` for the tables and figures named in 07. | Summarise each paper in two minutes and say how SealBid differs |
| 5 | 08 Question bank | Mock viva: one person asks random questions, the other answers, then swap. Rehearse the demo. |

## Both of you must know everything

Examiners can direct any question to either person, including about parts the other built or presented. A sensible split for presenting is shown below, but each of you should be able to answer every question in the bank.

| Part | Lead presenter | Backup |
|---|---|---|
| Problem, auction rules, security | Student A | Student B |
| Contract, gas and tests | Student A | Student B |
| Web app, Sepolia and demo | Student B | Student A |
| Concurrency engine and results | Student B | Student A |
| Papers | Split the four papers, two each | The other person |

## The one-minute pitch

> SealBid is a sealed-bid auction on Ethereum where a smart contract replaces the trusted auctioneer. Bidders first commit a salted SHA-256 hash of their bid with a fixed deposit, so nobody can see the bids. After bidding closes they reveal the bid and salt, the contract checks them against the hash, and the highest valid bid wins, with ties going to the lower address so transaction order cannot decide them. Losers withdraw their deposits, and bidders who never reveal lose them. The contract has 130 passing tests, including 14 named attacks, and it is deployed on Sepolia, where we ran a full auction through our web app. Separately, we built a Python engine that executes blocks of auction transactions in parallel using optimistic concurrency control. It always produces exactly the same result as serial execution, and runs about 3.5 to 4.2 times faster with 8 threads.

## Numbers to know

Every number comes from the project's own results files.

**Contract and tests**

| What | Value |
|---|---|
| Contract tests | 130 passing: 87 unit, 15 attack, 15 security, 9 shared-logic, 3 commitment, 1 setup |
| Engine tests | 27 passing |
| Custom errors | 29 in the contract, plus 1 from OpenZeppelin's ReentrancyGuard |
| State-changing functions | 9, with no administrator function |
| Deployed contract size | 7,179 bytes |
| Approved rule refinements | 10, listed in `DECISIONS.md` |

**Gas, local network (`gas.md`)**

| Operation | Gas |
|---|---:|
| First commit | 51,161 |
| Replace a commit | 31,944 |
| Reveal: first eligible bid / replaces the highest / not the highest / below reserve | 106,184 / 89,072 / 83,128 / 78,736 |
| Finalize | 38,408 |
| Pay winning bid / withdraw refund / withdraw proceeds | 43,047 / 44,953 / 32,571 |
| Deployment | 1,628,277 |
| Base paper, simple-deposit method (Table III) | Commit 110,928, reveal 83,119 |

**Sepolia (`sepolia.md`)**

| What | Value |
|---|---|
| Contract address | `0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74` |
| Live auction | 10 transactions, all successful |
| Gas compared with local | Deployment 11,420,217 (7.0 times), first commit 139,181 (2.7 times), finalize 46,808 (1.2 times) |

**Concurrency engine (`RESULTS.md`)**

| Experiment | Result |
|---|---|
| A: block size, 8 threads, 25% conflict | Speedup 2.60 at 49 transactions, rising to 4.18 at 498 |
| B: threads, 100 transactions | 0.98, 1.88, 3.04, 3.62 and 3.07 times at 1, 2, 4, 8 and 16 threads. Aborts per block: 0, 1.5, 4.4, 8.9, 15.8. |
| C: conflict, 8 threads | 3.69, 3.74, 3.51 and 3.48 times at 10%, 25%, 50% and 90%. Aborts per block: 8.4, 8.9, 13.4, 20. |
| Why C barely fell | At 90%, only 3.9 of the hot auction's 29 reveals became the new highest bid |
| Simulated work | 36 SHA-256 hashes of 64 KB per transaction, about 1 ms |
| Machine | Intel i7-14650HX, 16 cores and 24 logical processors |

**Papers (`07-papers.md`)**

| Paper | Key figure |
|---|---|
| OptSmart, PDP 2019 | Miner speedup 3.6 times (BTO) and 3.7 times (MVTO). Validator 40.8 and 47.1 times. |
| OptSmart, journal | Miner 4.49 and 5.21 times. Validator 7.68 and 8.60 times. |
| Conthereum | At 8 cores: 3.25 to 7.08 times as proposer, 2.72 to 4.73 times as attestor, computed from its schedule |
| Chin et al. | Their fund-binding protocol costs 265,204 gas per bidder |

## Demo checklist

- **Before the viva:** run the local demo from `docs/DEMO.md` once on the presentation laptop. Use 5-minute reveal and payment periods, so there is time to talk.
- **MetaMask:** keep the three test accounts imported and the local network added. After restarting the local node, clear MetaMask's activity data for those accounts, or transactions fail with nonce errors.
- **Brave:** set `brave://settings/wallet` to **Extensions (no fallback)**.
- **Sepolia:** to show the live auction, open the app on Sepolia with `VITE_SEPOLIA_RPC_URL` set in `.env`, and open "Sepolia demo". Its event log loads in 10-block pieces, so give it a few seconds.
- **Backup plan:** if the network or a demo step fails, show the Etherscan links in `docs/results/sepolia.md` and the test run (`npm run test:contracts`) instead.

## Be honest about what the project does not do

Examiners respect clear limits more than overclaiming. Say these plainly if asked:

- **No fund binding.** The fixed deposit does not prove the winner can afford the bid. The base paper solves this with one-time addresses and DECO.
- **The seller can bid through a second address,** and recover forfeited deposits.
- **The engine runs outside Ethereum,** with simulated work, so it does not speed up Ethereum itself.
- **No block graph or concurrent validator,** which is the other half of OptSmart's design.
- **No opacity.** The OCC executor does not give aborting transactions a consistent view the way OptSmart's STM does. It detects the problem and retries instead.
- **Unexplained Sepolia gas.** Sepolia charged more gas than the local simulation, and the exact cause was not confirmed.
