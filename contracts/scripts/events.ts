// Prints every event the deployed SealBid contract has emitted, oldest first,
// like the Events tab on a block explorer. Useful on the local node, which has
// no Etherscan. Optional: AUCTION=<id> to show one auction only.
//   npm run events:local
import { readFileSync } from "node:fs";
import { network } from "hardhat";
import { formatEther, type Address } from "viem";

const { viem, networkName } = await network.create();
const publicClient = await viem.getPublicClient();

const file = new URL(`../deployments/${networkName}.json`, import.meta.url);
const deployment = JSON.parse(readFileSync(file, "utf8")) as { address: Address; deploymentBlock: string };
const house = await viem.getContractAt("SealBidAuctionHouse", deployment.address);

const only = process.env.AUCTION ? BigInt(process.env.AUCTION) : undefined;
const logs = await publicClient.getContractEvents({
  address: deployment.address,
  abi: house.abi,
  fromBlock: BigInt(deployment.deploymentBlock),
  toBlock: "latest",
});

function show(value: unknown, key: string): string {
  if (typeof value === "bigint") {
    if (/amount|bid|deposit|price|value|refund|proceeds/i.test(key)) return `${formatEther(value)} ETH`;
    if (/deadline|time|At$/i.test(key) && value > 1_000_000_000n) {
      return new Date(Number(value) * 1000).toLocaleString();
    }
    return value.toString();
  }
  return String(value);
}

console.log(`Contract ${deployment.address} on ${networkName}\n`);
let shown = 0;
for (const log of logs) {
  const args = (log.args ?? {}) as Record<string, unknown>;
  if (only !== undefined && args.auctionId !== only) continue;
  const block = await publicClient.getBlock({ blockNumber: log.blockNumber });
  const time = new Date(Number(block.timestamp) * 1000).toLocaleTimeString();
  console.log(`block ${log.blockNumber}  ${time}  ${log.eventName}`);
  console.log(`  tx ${log.transactionHash}`);
  for (const [key, value] of Object.entries(args)) console.log(`  ${key}: ${show(value, key)}`);
  console.log("");
  shown += 1;
}
console.log(`${shown} event(s)`);
