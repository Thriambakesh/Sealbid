import { mkdirSync, writeFileSync } from "node:fs";
import { network } from "hardhat";
import { getAddress } from "viem";

const { viem, networkName } = await network.create();
const publicClient = await viem.getPublicClient();

const { contract, deploymentTransaction } = await viem.sendDeploymentTransaction("SealBidAuctionHouse");
const receipt = await publicClient.waitForTransactionReceipt({ hash: deploymentTransaction.hash });
if (receipt.status !== "success") throw new Error("Deployment failed");

const deployment = {
  network: networkName,
  chainId: await publicClient.getChainId(),
  address: getAddress(contract.address),
  deploymentBlock: receipt.blockNumber.toString(),
  transactionHash: receipt.transactionHash,
};

// The frontend reads this file to find the contract. It contains no secrets.
const directory = new URL("../deployments/", import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL(`${networkName}.json`, directory), `${JSON.stringify(deployment, null, 2)}\n`);

console.log(`SealBidAuctionHouse deployed to ${deployment.address} on ${networkName}`);
