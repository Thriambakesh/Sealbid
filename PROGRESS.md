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
