import assert from "node:assert/strict";
import { describe, it } from "node:test";
import hre from "hardhat";
import { getAddress } from "viem";
import { sealBidAuctionHouseAbi } from "../../shared/abi.js";
import { contractErrorMessages } from "../../shared/errors.js";
import { fetchInBlockRanges } from "../../shared/logs.js";
import { phaseAt } from "../../shared/phase.js";
import { createRevealKey, parseRevealKey } from "../../shared/revealKey.js";
import { ALICE_BID, deployFixture, saltFor } from "../test-support/helpers.js";

type Fixture = Awaited<ReturnType<typeof deployFixture>>;

async function assertPhaseMatches(f: Fixture, auctionId: bigint) {
  const now = BigInt(await f.time.latest());
  const auction = await f.house.read.getAuction([auctionId]);
  assert.equal(phaseAt(auction, now), await f.house.read.getPhase([auctionId]));
}

function sampleKey(f: Fixture) {
  const bidder = f.addressOf(f.alice);
  return createRevealKey({
    chainId: f.chainId,
    contract: f.contractAddress,
    auctionId: 1n,
    bidder,
    bidAmount: ALICE_BID,
    salt: saltFor(bidder),
  });
}

describe("shared frontend logic", () => {
  it("the committed ABI matches the compiled contract", async () => {
    const { abi } = await hre.artifacts.readArtifact("SealBidAuctionHouse");
    assert.deepEqual(sealBidAuctionHouseAbi, abi);
  });

  it("every contract error has a readable message", () => {
    const names = sealBidAuctionHouseAbi.filter((item) => item.type === "error").map((item) => item.name);
    assert.deepEqual(names.filter((name) => !contractErrorMessages[name]), []);
  });

  it("the browser phase matches the contract through a paid auction", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await assertPhaseMatches(f, auction.id);
    await f.time.increaseTo(auction.commitDeadline);
    await assertPhaseMatches(f, auction.id);
    await f.time.increaseTo(auction.commitDeadline + 1n);
    await assertPhaseMatches(f, auction.id);
    await f.time.increaseTo(auction.revealDeadline);
    await assertPhaseMatches(f, auction.id);
    await f.time.increaseTo(auction.revealDeadline + 1n);
    await assertPhaseMatches(f, auction.id);

    const paid = await f.paidAuction();
    await assertPhaseMatches(f, paid.id);
  });

  it("the browser phase matches the contract for overdue, defaulted and no-winner auctions", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await assertPhaseMatches(f, id);
    await f.time.increaseTo(paymentDeadline);
    await assertPhaseMatches(f, id);
    await f.time.increaseTo(paymentDeadline + 1n);
    await assertPhaseMatches(f, id);
    await f.house.write.declareDefault([id]);
    await assertPhaseMatches(f, id);

    const empty = await f.createAuction();
    await f.time.increaseTo(empty.revealDeadline);
    await f.house.write.finalize([empty.id]);
    await assertPhaseMatches(f, empty.id);
  });

  it("a reveal key survives being saved and loaded, and works at reveal", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    const key = sampleKey(f);
    const loaded = parseRevealKey(JSON.stringify(key));
    assert.deepEqual(loaded, key);

    await f.house.write.commitBid([auction.id, loaded.commitment], {
      account: f.alice.account,
      value: auction.deposit,
    });
    await f.time.increaseTo(auction.commitDeadline);
    await f.house.write.revealBid([auction.id, BigInt(loaded.bidAmountWei), loaded.salt], {
      account: f.alice.account,
    });
    const status = await f.house.read.getBidderStatus([auction.id, getAddress(loaded.bidder)]);
    assert.equal(status.revealed, true);
  });

  it("an edited reveal key is rejected", async () => {
    const f = await deployFixture();
    const edited = { ...sampleKey(f), bidAmountWei: "1" };
    assert.throws(() => parseRevealKey(JSON.stringify(edited)), /changed or damaged/);
  });

  it("log fetching splits a large range for a provider with a 10-block limit", async () => {
    const requested: [bigint, bigint][] = [];
    const limitedProvider = async (from: bigint, to: bigint) => {
      if (to - from + 1n > 10n) throw new Error("block range too large");
      requested.push([from, to]);
      const blocks: bigint[] = [];
      for (let block = from; block <= to; block++) blocks.push(block);
      return blocks;
    };

    const blocks = await fetchInBlockRanges(100n, 194n, limitedProvider);
    assert.deepEqual(blocks, Array.from({ length: 95 }, (_, index) => 100n + BigInt(index)));
    assert.equal(requested.length, 10);
    assert.deepEqual(await fetchInBlockRanges(5n, 4n, limitedProvider), []);
  });

  it("log fetching uses one request when the provider allows the whole range", async () => {
    let calls = 0;
    const blocks = await fetchInBlockRanges(1n, 500n, async (from, to) => {
      calls++;
      return [from, to];
    });
    assert.deepEqual(blocks, [1n, 500n]);
    assert.equal(calls, 1);
  });

  it("a file that is not a reveal key is rejected", () => {
    assert.throws(() => parseRevealKey("not json"), /not a SealBid reveal key/);
    assert.throws(() => parseRevealKey("{}"), /not a SealBid reveal key/);
    assert.throws(() => parseRevealKey("null"), /not a SealBid reveal key/);
  });
});
