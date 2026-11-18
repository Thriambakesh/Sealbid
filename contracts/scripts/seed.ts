import { readFileSync } from "node:fs";
import { network } from "hardhat";
import { parseEther, type Address } from "viem";

const LOCAL_CHAIN_ID = 31337;
const MINUTE = 60n;

const demoAuctions = [
  { description: "Film camera, 1970s, fully working", commit: 10n, reveal: 10n, deposit: "0.1", reserve: "0.5" },
  { description: "First-edition poster, signed", commit: 5n, reveal: 5n, deposit: "0.2", reserve: "0" },
  { description: "Mechanical keyboard, hand-built", commit: 2n, reveal: 3n, deposit: "0.05", reserve: "0.1" },
];

const { viem, networkName } = await network.create();
const publicClient = await viem.getPublicClient();
if ((await publicClient.getChainId()) !== LOCAL_CHAIN_ID) {
  throw new Error("The seed script only runs on the local node");
}

const file = new URL(`../deployments/${networkName}.json`, import.meta.url);
const { address } = JSON.parse(readFileSync(file, "utf8")) as { address: Address };
const house = await viem.getContractAt("SealBidAuctionHouse", address);

for (const auction of demoAuctions) {
  const { timestamp } = await publicClient.getBlock();
  const commitDeadline = timestamp + auction.commit * MINUTE;
  const hash = await house.write.createAuction([
    commitDeadline,
    commitDeadline + auction.reveal * MINUTE,
    parseEther(auction.deposit),
    parseEther(auction.reserve),
    10n * MINUTE,
    auction.description,
  ]);
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`Created: ${auction.description}`);
}
