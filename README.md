# SealBid

SealBid is a sealed-bid auction on Ethereum in which a smart contract replaces the trusted auctioneer. Bidders first commit a salted hash of their bid with a fixed deposit. After bidding closes they reveal the bid, the contract checks it against the hash, and the highest valid bid wins.

The project also includes a Python engine that executes blocks of auction transactions both one at a time and in parallel, using optimistic concurrency control, and compares their throughput, speedup and abort rate.

It is a semester project for CSD436 (Blockchain Technology) at Shiv Nadar University, built by Thriambakesh S P and E Jaidev.

## How it fits together

```mermaid
flowchart LR
    subgraph app["Web app and contract"]
        B["Browser<br/>React, wagmi, viem"] -- "asks to sign" --> M["MetaMask"]
        M -- "signed transactions" --> C["SealBidAuctionHouse<br/>local node or Sepolia"]
        C -- "reads and events, over RPC" --> B
    end
    subgraph engine["Concurrency engine (Python)"]
        W["workload.py<br/>seeded block"] --> S["serial.py<br/>one at a time"]
        W --> O["occ.py<br/>parallel, optimistic"]
        S --> R["bench.py<br/>CSVs and plots"]
        O --> R
    end
```

The engine contains a Python copy of the contract's rules (`contract.py`). It runs outside Ethereum, because Ethereum clients execute transactions one at a time.

## Auction rules in short

1. **Commit,** until the commit deadline: send `sha256(chain, contract, auction, bidder, bid, salt)` with the fixed deposit. A bidder can replace their commitment before the deadline without paying again.
2. **Reveal,** after the commit deadline and until the reveal deadline: send the bid and salt. A mismatch reverts, and the bidder can retry until the deadline.
3. **Finalize,** after the reveal deadline: anyone can record the result. The highest bid that covers both the reserve price and the deposit wins, and a tie goes to the lower address.
4. **Settle:** the winner pays the bid minus the deposit within the payment window, or anyone can declare a default. Valid revealers who lost withdraw their deposits. The seller claims the deposits of bidders who never revealed and withdraws their proceeds.

The full specification and every design decision are in [DECISIONS.md](DECISIONS.md).

## Requirements

- Node.js 22.13 or later, with npm
- Python 3.12
- Git
- MetaMask, only for using the web app

## Setup

Run these from the repository root in PowerShell.

```powershell
npm ci
```

```powershell
py -3.12 -m venv engine\.venv
```

```powershell
engine\.venv\Scripts\python -m pip install -r engine\requirements.txt
```

## Run the tests

Compile the contract, then run the 130 contract tests, including the attack and security-property tests:

```powershell
npm run compile
```

```powershell
npm run test:contracts
```

Check that the web app builds:

```powershell
npm run build:frontend
```

Run the engine tests, including the check that parallel execution matches serial execution:

```powershell
cd engine; .venv\Scripts\python -m pytest; cd ..
```

## Run the web app locally

Start the local blockchain and leave it running:

```powershell
npm run local:node
```

In a second window, deploy the contract and create three sample auctions:

```powershell
npm run local:deploy
```

Then start the app and open <http://localhost:5173>:

```powershell
npm run dev:frontend
```

[docs/DEMO.md](docs/DEMO.md) gives click-by-click steps for a full auction with three MetaMask accounts, including MetaMask setup.

## Use Sepolia

SealBid is deployed on Sepolia at [`0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74`](https://sepolia.etherscan.io/address/0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74). To use it, copy `.env.example` to `.env` and set `VITE_SEPOLIA_RPC_URL` to a Sepolia RPC URL. Then start the app and choose **Sepolia** at the top.

To deploy your own copy, also set `SEPOLIA_RPC_URL`, and set `SEPOLIA_PRIVATE_KEY` for a test-only wallet holding Sepolia ETH. Then run:

```powershell
npm run deploy:sepolia --workspace contracts
```

This rebuilds [docs/results/sepolia.md](docs/results/sepolia.md) from the transactions on Sepolia:

```powershell
npm run sepolia-report
```

## Measure gas

This regenerates [docs/results/gas.md](docs/results/gas.md), which compares commit and reveal gas with the base paper:

```powershell
npm run gas
```

This writes per-function statistics for the whole test suite to `docs/results/gas-stats.json`:

```powershell
npm run test:gas-stats
```

## Run the concurrency benchmarks

Run experiments A to C. It takes a few minutes and writes CSVs, plots and machine details to `docs/results/engine/`:

```powershell
cd engine; .venv\Scripts\python bench.py; cd ..
```

Explain where aborts come from:

```powershell
cd engine; .venv\Scripts\python analyze_conflicts.py; cd ..
```

Add `--quick` to `bench.py` for a short check run that writes to `engine/.bench-quick/`.

## Results

| Measure | Result | Details |
|---|---|---|
| First commit | 51,161 gas, against the paper's 110,928 | [gas.md](docs/results/gas.md) |
| Reveal | 78,736 to 106,184 gas depending on the case, against the paper's 83,119 | [gas.md](docs/results/gas.md) |
| Sepolia | Every function used more gas than locally, most of all those that store new data | [sepolia.md](docs/results/sepolia.md) |
| Parallel speedup | 2.6 to 4.2 times serial with 8 threads, depending on block size | [RESULTS.md](docs/results/RESULTS.md) |
| High conflict | Speedup fell only from 3.7 to 3.5 times as the hot-auction share rose from 10% to 90% | [RESULTS.md](docs/results/RESULTS.md) |

## Documents

| Document | Contents |
|---|---|
| [docs/SECURITY.md](docs/SECURITY.md) | Each security property, the mechanism that provides it and the test that demonstrates it |
| [docs/DEMO.md](docs/DEMO.md) | Step-by-step demo with MetaMask |
| [docs/VIVA-NOTES.md](docs/VIVA-NOTES.md) | Plain explanations of each part and likely viva questions |
| [docs/STUDY-GUIDE.md](docs/STUDY-GUIDE.md) | Detailed walkthrough of the blockchain implementation and concurrency, with reading questions for each paper |
| [docs/results/RESULTS.md](docs/results/RESULTS.md) | Concurrency findings and comparison with OptSmart and Conthereum |
| [DECISIONS.md](DECISIONS.md) | Design decisions, approved rule changes and tool versions |
| [PROGRESS.md](PROGRESS.md) | What each step did, how to verify it, and the concepts it introduced |

## Repository layout

| Folder | Contents |
|---|---|
| `contracts/` | Hardhat project: the Solidity contract, tests and scripts |
| `frontend/` | React web app |
| `shared/` | TypeScript code used by both the tests and the web app |
| `engine/` | Python concurrency engine, tests and benchmarks |
| `docs/` | Security notes, demo steps, viva notes and results |

## Known limitations

- **No fund binding.** A fixed deposit does not prove the winner can afford the bid.
- **Revealed bids are public,** including losing bids.
- **Off-chain bid rigging** between bidders cannot be prevented by any commit-reveal scheme.
- **A miner could censor a reveal.** A longer reveal window lowers this risk but does not remove it.
- **A seller can bid from a second address.** Forfeited and defaulted deposits go to the seller, so this can influence or effectively cancel an auction.
- **Item delivery is not verified** by the contract.
- **Lost reveal keys cannot be recovered.** A bidder who loses their reveal key file and browser data cannot reveal, and forfeits the deposit.
- **The engine runs outside the EVM.** It shows what parallel execution could achieve for this workload, not a speedup on Ethereum.
- **Event history on free RPC plans is slow.** The free Alchemy plan allows 10 blocks per log request, so loading history slows down as the contract ages.

The full list, with the security reasoning, is in [docs/SECURITY.md](docs/SECURITY.md).
