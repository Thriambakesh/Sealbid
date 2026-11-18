import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, parseEther, type Hex } from "viem";
import { computeCommitment } from "../../shared/commitment.js";

const DEPOSIT = parseEther("1");
const SALT_A: Hex = `0x${"11".repeat(32)}`;
const SALT_B: Hex = `0x${"ff".repeat(32)}`;

async function setup() {
  const { viem, networkHelpers } = await network.create();
  const [seller, bidder, otherBidder] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const auctionHouse = await viem.deployContract("SealBidAuctionHouse");
  const now = BigInt(await networkHelpers.time.latest());
  const commitDeadline = now + 100n;
  const revealDeadline = now + 200n;

  await auctionHouse.write.createAuction(
    [commitDeadline, revealDeadline, DEPOSIT, 0n, 3600n, "Test item"],
    { account: seller.account },
  );

  const chainId = BigInt(await publicClient.getChainId());
  const contractAddress = getAddress(auctionHouse.address);
  const bidderAddress = getAddress(bidder.account.address);
  const otherBidderAddress = getAddress(otherBidder.account.address);

  return {
    auctionHouse,
    bidder,
    bidderAddress,
    chainId,
    commitDeadline,
    contractAddress,
    networkHelpers,
    otherBidderAddress,
  };
}

describe("computeCommitment", () => {
  it("matches the contract for different bids, bidders and salts", async () => {
    const { auctionHouse, bidderAddress, chainId, contractAddress, otherBidderAddress } =
      await setup();

    const cases = [
      { auctionId: 1n, bidder: bidderAddress, bidAmount: 0n, salt: SALT_A },
      { auctionId: 1n, bidder: bidderAddress, bidAmount: DEPOSIT, salt: SALT_B },
      { auctionId: 7n, bidder: otherBidderAddress, bidAmount: parseEther("2.5"), salt: SALT_A },
      { auctionId: 2n ** 64n, bidder: otherBidderAddress, bidAmount: 2n ** 256n - 1n, salt: SALT_B },
    ];

    for (const testCase of cases) {
      const fromHelper = computeCommitment({ chainId, contractAddress, ...testCase });
      const fromContract = await auctionHouse.read.computeCommitment([
        testCase.auctionId,
        testCase.bidder,
        testCase.bidAmount,
        testCase.salt,
      ]);
      assert.equal(fromHelper, fromContract);
    }
  });

  it("changes when the bidder or auction changes", async () => {
    const { bidderAddress, chainId, contractAddress, otherBidderAddress } = await setup();
    const base = {
      chainId,
      contractAddress,
      auctionId: 1n,
      bidder: bidderAddress,
      bidAmount: DEPOSIT,
      salt: SALT_A,
    };

    const original = computeCommitment(base);
    assert.notEqual(original, computeCommitment({ ...base, bidder: otherBidderAddress }));
    assert.notEqual(original, computeCommitment({ ...base, auctionId: 2n }));
  });

  it("produces a commitment the contract accepts at reveal", async () => {
    const { auctionHouse, bidder, bidderAddress, chainId, commitDeadline, contractAddress, networkHelpers } =
      await setup();
    const bidAmount = parseEther("2");
    const commitment = computeCommitment({
      chainId,
      contractAddress,
      auctionId: 1n,
      bidder: bidderAddress,
      bidAmount,
      salt: SALT_A,
    });

    await auctionHouse.write.commitBid([1n, commitment], {
      account: bidder.account,
      value: DEPOSIT,
    });
    await networkHelpers.time.increaseTo(commitDeadline + 1n);
    await auctionHouse.write.revealBid([1n, bidAmount, SALT_A], { account: bidder.account });

    const status = await auctionHouse.read.getBidderStatus([1n, bidderAddress]);
    assert.equal(status.revealed, true);
    assert.equal(status.amount, bidAmount);

    const [highestBidder, highestBid] = await auctionHouse.read.getHighestBid([1n]);
    assert.equal(getAddress(highestBidder), bidderAddress);
    assert.equal(highestBid, bidAmount);
  });
});
