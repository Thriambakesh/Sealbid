# Progress

## Step 1: Setup (complete)

**What was done**

- Created the git repository, folder layout, `.gitignore`, `.env.example`, `README.md`, `PROGRESS.md` and `DECISIONS.md`.
- Set up an npm workspace containing the Hardhat project and the React frontend.
- Added a placeholder contract, a placeholder web page and small smoke tests.
- Set up the Python engine package with pytest in `engine/.venv`.

**How to verify**

Run these from the repository root after following the setup in `README.md`.

```powershell
npm run compile
```

```powershell
npm run test:contracts
```

```powershell
npm run build:frontend
```

```powershell
cd engine; .venv\Scripts\python -m pytest; cd ..
```

Results of the run for this step: the contract compiled with solc 0.8.38, 1 contract test passed, the frontend built, and 3 engine tests passed.

**Open issues**

- Whether Sepolia accepts the `osaka` EVM target will be confirmed at deployment in Step 5.
- wagmi is installed but not used yet. It is first exercised in Step 4.

**New concepts**

A *workspace* lets several npm projects in one repository share a single `node_modules` folder, which is why the contract tests and the frontend can use the same copy of viem. *Hardhat* compiles Solidity and runs tests on a simulated Ethereum network on your own computer, so no real ETH is needed. The Solidity *optimizer* rewrites compiled code to use less gas, and the *EVM target* says which version of Ethereum's virtual machine the code is built for. *Pinning* a dependency means recording one exact version, so everyone installs the same code and results can be reproduced. A *virtual environment* (`engine/.venv`) keeps this project's Python packages separate from the rest of your computer.

## Step 2: Smart contract (complete)

**What was done**

- Implemented every function, event, custom error and view in `contracts/contracts/SealBidAuctionHouse.sol`, including the approved rule changes in `DECISIONS.md`.
- Added NatSpec comments and the Section 3.5 definition of collusion resistance to the contract.
- Added the shared helper `shared/commitment.ts`.
- Added `contracts/test/commitment.test.ts`, which compares the helper with the contract and uses a helper commitment in a real commit and reveal.

**How to verify**

```powershell
npm run compile
```

```powershell
npm run test:contracts
```

Results of the run for this step: a clean forced compile with solc 0.8.38 printed no warnings, the deployed contract is 7,179 bytes, and 4 contract tests passed.

**Open issues**

- Most contract rules are not tested yet. Step 3 adds the full unit tests, attack tests and gas measurements.

**New concepts**

A *commitment* is a hash that fixes a bid without showing it, and the random *salt* stops anyone from guessing the bid by hashing likely amounts. A *custom error* is a named reason for a revert, which is cheaper than a text message and lets tests check the exact failure. An *event* is a log entry stored with the transaction, which apps can read but contracts cannot. *Checks-effects-interactions* means checking the rules, updating storage and only then sending ETH, so a malicious receiver cannot act on old state. A *pull payment* means each person withdraws their own money, so one rejecting address cannot block anybody else.

## Step 3: Tests, security and gas (complete)

**What was done**

- Added unit tests for every function's success path and every custom error, including the exact boundaries T1, T1+1, T2 and T2+1.
- Added the 14 named attack tests, plus a second reentrancy test for `withdrawProceeds`.
- Added tests for each security property and each collusion-resistance guarantee.
- Added `shared/winner.ts`, which recomputes the winner from public events.
- Added `scripts/measure-gas.ts`, which generates `docs/results/gas.md` from transaction receipts.
- Wrote `docs/SECURITY.md`.

**How to verify**

```powershell
npm run test:contracts
```

```powershell
npm run test:gas-stats
```

```powershell
npm run gas
```

Results of the run for this step: 121 contract tests passed, the forced compile printed no warnings, and two runs of `npm run gas` produced identical reports. The first commit used 51,161 gas against the paper's 110,928. The reveal used between 78,736 and 106,184 gas depending on the case, against the paper's 83,119.

**Open issues**

- The gas comparison is not like-for-like, because the paper's contract was not rerun here.
- The most expensive reveal case costs more than the paper's reveal, because it writes the running highest bid for the first time.

**New concepts**

A *unit test* checks one rule, while an *attack test* plays the part of someone trying to break the rules. A *boundary test* checks the exact second a rule changes, because off-by-one mistakes hide there. *Reentrancy* means a contract receiving ETH calls back into the sender before the first call has finished, and a *reentrancy guard* blocks that second entry. *Gas* measures the computation and storage a transaction uses, and writing a storage slot for the first time costs far more than changing an existing value. A *transaction receipt* is the network's record of a finished transaction, including the gas it actually used.

## Step 4: Local deployment and frontend (complete)

**What was done**

- Added `deploy.ts`, `seed.ts` and `export-abi.ts`, plus a local node that mines a block every 2 seconds.
- Built the auction list, create auction and auction pages with wagmi and viem.
- Added salt generation, reveal key storage and download, reveal key file loading, the event log and the "Verify winner" button.
- Added readable errors, transaction states and ETH formatting.
- Added tests that keep the shared ABI, error messages, phase logic and reveal keys correct.
- Wrote `docs/DEMO.md`.

**How to verify**

Follow `docs/DEMO.md`. The automated checks are:

```powershell
npm run test:contracts
```

```powershell
npm run build:frontend
```

Results of the run for this step: 128 contract tests passed, the frontend built, the forced compile printed no warnings, and `npm run gas` reproduced the same report.

A browser test on the local node used a temporary stand-in wallet injected into the page, with the node's test accounts. It covered creating an auction, three commits, replacing a bid, cancelling in the wallet, reveals from browser storage and from a file, rejecting a wrong reveal key, finalizing, "Verify winner", paying, a refund, claiming a forfeit, withdrawing proceeds and declaring a default. The contract balance was 0 after the first complete auction.

**Open issues**

- The MetaMask run on 2026-11-25 covered the brief's scenario across two auctions rather than one. In "Demo clock", both bidders committed and neither revealed, so it ended with no winner and the seller claimed and withdrew both deposits. In "Demo clock 2", both bidders revealed, the winner paid, the loser was refunded and the seller withdrew. Every contract function ran through MetaMask in Brave, and the contract balance read 0 ETH afterwards. This is recorded as meeting the completion check. To show the exact scenario in a single auction, follow `docs/DEMO.md`.
- A 3-minute reveal period was too short for a first run, so `docs/DEMO.md` now uses 5 minutes for reveal and payment.
- Vite warns that the JavaScript bundle is larger than 500 kB. This does not stop the build, and it does not matter for this demo.

**New concepts**

An *ABI* describes a contract's functions and events so an app can encode calls and decode results. A *wallet* such as MetaMask holds private keys and signs transactions, while the *RPC node* answers questions about the chain and broadcasts transactions. *wagmi* gives React hooks for wallets and contract reads, and *viem* is the lower-level library that encodes data and talks to nodes. A *reveal key* is the bid and salt saved after committing, and losing it means the bid cannot be revealed. A *simulation* runs a transaction without saving its result, so the app can show a clear error before asking the wallet to sign.

## Step 5: Sepolia deployment (complete)

**What was done**

- Deployed `SealBidAuctionHouse` to Sepolia at `0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74` and saved `contracts/deployments/sepolia.json`.
- Ran one complete auction on Sepolia through the web app and MetaMask on 2026-11-25. The auction was created, two bids were committed and revealed, then it was finalized and verified, the winner paid, the loser was refunded and the seller withdrew.
- Fixed the event log on Sepolia. The free Alchemy plan only allows 10 blocks per log request, so the app now fetches history in 10-block pieces and keeps what it has already fetched. "Verify winner" now stays disabled until the history has loaded.
- Added `npm run sepolia-report`, which writes `docs/results/sepolia.md` from on-chain receipts.

**How to verify**

```powershell
npm run sepolia-report
```

Every transaction in `docs/results/sepolia.md` links to Sepolia Etherscan. In the web app, choose **Sepolia**, open "Sepolia demo" and select **Verify winner**.

Results of the run for this step: all 10 Sepolia transactions succeeded. Before the fix, "Verify winner" reported a mismatch because no events had loaded. After the fix, it reported a match with 2 reveals. Sepolia used more gas than the local network for every function. Steps that store new data used 2.7 to 7 times as much, and the other steps 1.1 to 1.2 times as much.

**Open issues**

- The reason Sepolia gas is higher has not been confirmed. `gas.md` and `sepolia.md` are reported as separate measurements.
- With the free Alchemy plan, loading the event history takes one request per 10 blocks since deployment, so it gets slower as the contract ages. A paid RPC plan or an event indexer would remove this.

**New concepts**

A *testnet* such as Sepolia works like Ethereum but uses free test ETH, so a deployment can be tested in public without real money. An *RPC provider* such as Alchemy runs Ethereum nodes and answers the app's questions, and each plan has limits. *Etherscan* is a public website for looking up any transaction or contract by its address. A *network upgrade* can change how much gas an operation costs, so the same contract can use different gas on different networks.

## Step 6: Concurrency engine (complete)

**What was done**

- `state.py`: a key-value store with a version per key, plus `TxView`, which records each read's version and buffers writes.
- `contract.py`: a Python copy of every contract rule and revert, which produces the same commitment hashes as the Solidity contract.
- `workload.py`: seeded blocks with a chosen transaction count and conflict share.
- `serial.py` and `occ.py`: the sequential baseline and the optimistic executor with one global commit lock.
- `bench.py`: experiments A to C, with CSVs, plots and machine details in `docs/results/engine/`.
- `analyze_conflicts.py`: counts where aborts happen.
- `docs/results/RESULTS.md`: the findings.

**How to verify**

```powershell
cd engine; .venv\Scripts\python -m pytest; cd ..
```

```powershell
cd engine; .venv\Scripts\python bench.py; cd ..
```

Results of the run for this step: 27 engine tests passed. They include the correctness test, which checks 12 seeds at 1, 2, 4, 8 and 16 threads, and a check that conflicts really occurred. The full benchmark replayed every OCC run serially in commit order, and all matched. With 8 threads, speedup was 2.60 to 4.18 depending on block size, and it fell only from 3.69 to 3.48 as the hot-auction share rose from 10% to 90%.

**Open issues**

- Serial throughput varied between runs on this laptop, by up to about 25%. Speedups are reported per block, which reduces the effect.
- The first version ran all simulated work before the contract logic, and conflicts almost never happened. The work is now split before and after, as recorded in `DECISIONS.md`.

**New concepts**

A *read set* is the list of storage keys a transaction read, with the version of each, and a *write set* is the list of values it wants to store. *Optimistic concurrency control* runs transactions in parallel as if they will not clash, then checks the read set at commit time and reruns the transaction if anything it read has changed. An *abort* is one of those reruns. *Speedup* is how many times faster the parallel run is than the serial run for the same block. *Amdahl's law* estimates the best possible speedup when part of the work must run serially. Python's *GIL* lets only one thread run Python code at a time, but the hashing here releases it, so threads can really hash in parallel.

## Step 7: Documentation (complete)

**What was done**

- Rewrote `README.md` with a mermaid diagram, the auction rules in short, setup, tests, the local demo, Sepolia, gas, benchmarks, a results summary, links to every document and the known limitations.
- Wrote `docs/VIVA-NOTES.md`, with a plain explanation of each part and short answers to likely viva questions.

**How to verify**

Clone the repository into a new folder and follow `README.md` from "Setup".

Results of the run for this step: in a fresh clone of the `step-7-docs` branch, these all succeeded:
- `npm ci`, creating the Python environment and installing its packages
- `npm run compile`, `npm run test:contracts` (130 passed) and `npm run build:frontend`
- `pytest` (27 passed)
- `npm run gas`, which reproduced the same figures, and `bench.py --quick`

The local node and web app were not started in the clone, because they were tested with MetaMask in Step 4 and on Sepolia in Step 5.

**Open issues**

- Regenerating `gas.md` in a Windows checkout shows it as modified, because git converts its line endings. Its content does not change.

**New concepts**

A *mermaid diagram* is drawn from plain text, so it stays up to date in the repository and renders on GitHub. A *fresh-clone check* runs the setup on a clean copy of the repository, which catches steps that only work on the developer's own machine.

## CORE status

CORE is complete. All contract tests pass, the gas comparison exists, a full auction has run through the web app both locally and on Sepolia, the engine passes its correctness test, experiments A to C have results, and the documentation is written. NEXT items start only if the team agrees.

## Viva preparation pack

`docs/viva/` replaces the earlier `docs/VIVA-NOTES.md` and `docs/STUDY-GUIDE.md`, whose content it includes. It has a start-here guide with a study plan and a numbers cheat sheet, followed by documents on:
- blockchain foundations from scratch;
- the SealBid design;
- the smart contract;
- the web app and networks;
- concurrency foundations from scratch;
- the concurrency engine;
- the four reference papers.

It ends with a question bank of 110 questions with answers. The paper summaries were checked against copies of the papers downloaded to `papers/`, which git ignores. The storage layout was checked by reading raw storage slots on Hardhat.
