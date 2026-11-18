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
