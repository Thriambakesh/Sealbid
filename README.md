# SealBid

SealBid is a sealed-bid auction on Ethereum in which a smart contract replaces the trusted auctioneer. It also includes a Python engine that runs blocks of auction transactions sequentially and in parallel, so the two can be compared.

It is a semester project for CSD436 (Blockchain Technology) at Shiv Nadar University, built by Thriambakesh S P and E Jaidev.

**Status:** the auction contract, its tests, the security notes and the gas report are complete. The frontend and engine are built in later steps. See [PROGRESS.md](PROGRESS.md), [docs/SECURITY.md](docs/SECURITY.md) and [docs/results/gas.md](docs/results/gas.md).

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
