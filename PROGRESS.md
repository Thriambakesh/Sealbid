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
