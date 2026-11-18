import { existsSync } from "node:fs";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

// Secrets live in the .env file at the repository root. Node can read it
// without an extra library. The file is optional until Sepolia is used.
const envFile = new URL("../.env", import.meta.url);
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

export default defineConfig({
  plugins: [hardhatToolboxViem],
  solidity: {
    version: "0.8.38",
    settings: {
      // Pinned so that gas measurements stay reproducible
      evmVersion: "osaka",
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    // Used by `npm run local:node`. Mining a block every 2 seconds keeps the
    // chain's clock moving, so deadlines pass even when nobody sends a transaction.
    demo: {
      type: "edr-simulated",
      chainType: "l1",
      chainId: 31337,
      mining: {
        auto: true,
        interval: 2000,
      },
    },
    // Scripts use this to talk to the running local node
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
    },
    // These values are only read when the sepolia network is actually used
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
});
