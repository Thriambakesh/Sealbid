import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";

// Step 1 smoke test: the toolchain can compile, deploy and read a contract.
describe("project setup", () => {
  it("deploys the placeholder contract on the simulated network", async () => {
    const { viem } = await network.create();
    const auctionHouse = await viem.deployContract("SealBidAuctionHouse");

    assert.equal(await auctionHouse.read.auctionCount(), 0n);
  });
});
