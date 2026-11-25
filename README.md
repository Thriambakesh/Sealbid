# SealBid

SealBid is a sealed-bid auction on Ethereum in which a smart contract replaces the trusted auctioneer. It also includes a Python engine that runs blocks of auction transactions sequentially and in parallel, so the two can be compared.

It is a semester project for CSD436 (Blockchain Technology) at Shiv Nadar University, built by Thriambakesh S P and E Jaidev.

**Status:** the auction contract, its tests, the security notes, the gas report and the web app are complete, the contract is deployed on Sepolia, and the concurrency engine and its benchmarks are complete. The final documentation is the next step. See [PROGRESS.md](PROGRESS.md), [docs/SECURITY.md](docs/SECURITY.md) and [docs/results/gas.md](docs/results/gas.md).

## Requirements

- Node.js 22.13 or later, with npm
- Python 3.12
- Git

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

## Check that everything works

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

## Run the web app locally

Start the local node and leave it running:

```powershell
npm run local:node
```

In a second window, deploy the contract and create sample auctions:

```powershell
npm run local:deploy
```

Then start the app and open <http://localhost:5173>:

```powershell
npm run dev:frontend
```

[docs/DEMO.md](docs/DEMO.md) gives click-by-click steps, including MetaMask setup.

## Sepolia

SealBid is deployed on Sepolia at [`0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74`](https://sepolia.etherscan.io/address/0x9D18323f1b626E6AB6A9D9B21a10926a2A04ec74). To use it, copy `.env.example` to `.env`, set `VITE_SEPOLIA_RPC_URL`, start the app and choose **Sepolia** at the top.

To deploy your own copy, also set `SEPOLIA_RPC_URL` and `SEPOLIA_PRIVATE_KEY` for a test-only wallet holding Sepolia ETH, then run:

```powershell
npm run deploy:sepolia --workspace contracts
```

`npm run sepolia-report` rebuilds [docs/results/sepolia.md](docs/results/sepolia.md) from the transactions on Sepolia.

## Run the concurrency engine

The engine executes blocks of auction transactions serially and with optimistic concurrency control, then compares them. Run its tests:

```powershell
cd engine; .venv\Scripts\python -m pytest; cd ..
```

Run experiments A to C, which takes a few minutes and writes CSVs and plots to `docs/results/engine/`:

```powershell
cd engine; .venv\Scripts\python bench.py; cd ..
```

Explain where aborts come from:

```powershell
cd engine; .venv\Scripts\python analyze_conflicts.py; cd ..
```

The findings are in [docs/results/RESULTS.md](docs/results/RESULTS.md).

## Measure gas

This regenerates `docs/results/gas.md`.

```powershell
npm run gas
```

This writes per-function statistics for the whole test suite to `docs/results/gas-stats.json`.

```powershell
npm run test:gas-stats
```

## Repository layout

| Folder | Contents |
|---|---|
| `contracts/` | Hardhat project: Solidity contract, tests and scripts |
| `frontend/` | React web app |
| `shared/` | TypeScript code used by both the tests and the frontend |
| `engine/` | Python concurrency engine and benchmarks |
| `docs/` | Security notes, demo steps and results |

Design decisions and tool versions are in [DECISIONS.md](DECISIONS.md).
