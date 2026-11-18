import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeFunctionData, getAddress, parseEther, toFunctionSelector } from "viem";
import { ALICE_BID, BOB_BID, DEPOSIT, Phase, RESERVE, deployFixture, saltFor } from "../test-support/helpers.js";

const REENTRANCY_SELECTOR = toFunctionSelector("ReentrancyGuardReentrantCall()");
const REENTER_REFUND = 1;
const REENTER_PROCEEDS = 2;

describe("attacks", () => {
  it("attack 1: revealing with the wrong bid or salt is rejected and nothing changes", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    const alice = f.addressOf(f.alice);
    const before = await f.house.read.getBidderStatus([id, alice]);

    await f.assertions.revertWithCustomError(f.reveal(id, f.alice, ALICE_BID + 1n), f.house, "InvalidReveal");
    await f.assertions.revertWithCustomError(
      f.reveal(id, f.alice, ALICE_BID, saltFor(f.addressOf(f.bob))),
      f.house,
      "InvalidReveal",
    );

    assert.deepEqual(await f.house.read.getBidderStatus([id, alice]), before);
    assert.equal((await f.house.read.getHighestBid([id]))[1], 0n);
  });

  it("attack 2: copying another bidder's commitment and revealing their values fails", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    const alice = f.addressOf(f.alice);
    const salt = saltFor(alice);
    const copied = f.commitmentFor(auction.id, alice, ALICE_BID, salt);
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.house.write.commitBid([auction.id, copied], { account: f.bob.account, value: DEPOSIT });
    await f.time.increaseTo(auction.commitDeadline);

    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.bob, ALICE_BID, salt),
      f.house,
      "InvalidReveal",
    );
    await f.reveal(auction.id, f.alice, ALICE_BID);
    assert.equal(getAddress((await f.house.read.getHighestBid([auction.id]))[0]), alice);
  });

  it("attack 3: reusing a commitment from auction 1 in auction 2 fails", async () => {
    const f = await deployFixture();
    const first = await f.createAuction();
    const second = await f.createAuction();
    const alice = f.addressOf(f.alice);
    const fromFirst = f.commitmentFor(first.id, alice, ALICE_BID);
    await f.house.write.commitBid([second.id, fromFirst], { account: f.alice.account, value: DEPOSIT });
    await f.time.increaseTo(second.commitDeadline);

    await f.assertions.revertWithCustomError(f.reveal(second.id, f.alice, ALICE_BID), f.house, "InvalidReveal");
  });

  it("attack 4: committing after T1, revealing before T1 and revealing after T2 all fail", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.alice, ALICE_BID),
      f.house,
      "RevealNotStarted",
    );

    await f.time.increaseTo(auction.commitDeadline + 1n);
    await f.assertions.revertWithCustomError(f.commit(auction.id, f.bob, BOB_BID), f.house, "CommitPhaseOver");

    await f.time.increaseTo(auction.revealDeadline + 1n);
    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.alice, ALICE_BID),
      f.house,
      "RevealPhaseOver",
    );
  });

  it("attack 5: a wrong deposit or a second deposit on overwrite fails", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    await f.assertions.revertWithCustomErrorWithArgs(
      f.commit(id, f.alice, ALICE_BID, DEPOSIT + 1n),
      f.house,
      "IncorrectDeposit",
      [DEPOSIT, DEPOSIT + 1n],
    );

    await f.commit(id, f.alice, ALICE_BID);
    await f.assertions.revertWithCustomErrorWithArgs(
      f.commit(id, f.alice, BOB_BID, DEPOSIT),
      f.house,
      "IncorrectDeposit",
      [0n, DEPOSIT],
    );
  });

  it("attack 6: a double reveal, refund, finalize or payment fails", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    const { id } = auction;
    await f.reveal(id, f.alice, ALICE_BID);
    await f.reveal(id, f.bob, BOB_BID);
    await f.assertions.revertWithCustomError(f.reveal(id, f.alice, ALICE_BID), f.house, "AlreadyRevealed");

    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([id]);
    await f.assertions.revertWithCustomError(f.house.write.finalize([id]), f.house, "AlreadyFinalized");

    await f.house.write.withdrawRefund([id], { account: f.bob.account });
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.bob.account }),
      f.house,
      "AlreadyRefunded",
    );

    const value = ALICE_BID - DEPOSIT;
    await f.house.write.payWinningBid([id], { account: f.alice.account, value });
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([id], { account: f.alice.account, value }),
      f.house,
      "NoPaymentDue",
    );
  });

  it("attack 7: the winner trying to withdraw a refund fails", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.alice.account }),
      f.house,
      "WinnerCannotRefund",
    );

    await f.house.write.payWinningBid([id], { account: f.alice.account, value: ALICE_BID - DEPOSIT });
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.alice.account }),
      f.house,
      "WinnerCannotRefund",
    );
  });

  it("attack 8: a bidder who never revealed gets no refund and the seller can claim the deposit", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.carol.account }),
      f.house,
      "NotRevealed",
    );

    await f.house.write.claimForfeits([id, [f.addressOf(f.carol)]], { account: f.seller.account });
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
  });

  it("attack 9: a reentrancy attacker trying to re-enter withdrawRefund fails", async () => {
    const f = await deployFixture();
    const attacker = await f.viem.deployContract("ReentrancyAttacker", [f.house.address]);
    const attackerAddress = getAddress(attacker.address);
    const auction = await f.createAuction();
    await attacker.write.commitBid([auction.id, f.commitmentFor(auction.id, attackerAddress, BOB_BID)], {
      value: DEPOSIT,
    });
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.commit(auction.id, f.bob, BOB_BID);
    await f.time.increaseTo(auction.commitDeadline);
    await attacker.write.revealBid([auction.id, BOB_BID, saltFor(attackerAddress)]);
    await f.reveal(auction.id, f.alice, ALICE_BID);
    await f.reveal(auction.id, f.bob, BOB_BID);
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);
    await attacker.write.setMode([REENTER_REFUND, auction.id]);

    await f.assertions.balancesHaveChanged(attacker.write.withdrawRefund([auction.id]), [
      { address: attackerAddress, amount: DEPOSIT },
      { address: f.contractAddress, amount: -DEPOSIT },
    ]);

    assert.equal(await attacker.read.attempts(), 1n);
    assert.equal(await attacker.read.lastAttemptSucceeded(), false);
    assert.equal(await attacker.read.lastError(), REENTRANCY_SELECTOR);
  });

  it("attack 9b: a reentrancy attacker trying to re-enter withdrawProceeds fails", async () => {
    const f = await deployFixture();
    const attacker = await f.viem.deployContract("ReentrancyAttacker", [f.house.address]);
    const attackerAddress = getAddress(attacker.address);
    const params = await f.auctionParams();
    await attacker.write.createAuction([
      params.commitDeadline,
      params.revealDeadline,
      params.deposit,
      params.reservePrice,
    ]);
    await f.commit(1n, f.alice, ALICE_BID);
    await f.time.increaseTo(params.commitDeadline);
    await f.reveal(1n, f.alice, ALICE_BID);
    await f.time.increaseTo(params.revealDeadline);
    await f.house.write.finalize([1n]);
    await f.house.write.payWinningBid([1n], { account: f.alice.account, value: ALICE_BID - DEPOSIT });
    await attacker.write.setMode([REENTER_PROCEEDS, 1n]);

    await f.assertions.balancesHaveChanged(attacker.write.withdrawProceeds(), [
      { address: attackerAddress, amount: ALICE_BID },
    ]);

    assert.equal(await attacker.read.lastAttemptSucceeded(), false);
    assert.equal(await attacker.read.lastError(), REENTRANCY_SELECTOR);
    assert.equal(await f.house.read.proceeds([attackerAddress]), 0n);
  });

  it("attack 10: two equal bids revealed in either order give the same winner, the lower address", async () => {
    const f = await deployFixture();
    const tiedBid = parseEther("2");
    const aliceAddress = f.addressOf(f.alice);
    const bobAddress = f.addressOf(f.bob);
    const lower = BigInt(aliceAddress) < BigInt(bobAddress) ? aliceAddress : bobAddress;

    const first = await f.createAuction();
    const second = await f.createAuction();
    for (const auction of [first, second]) {
      await f.commit(auction.id, f.alice, tiedBid);
      await f.commit(auction.id, f.bob, tiedBid);
    }
    await f.time.increaseTo(second.commitDeadline);

    await f.reveal(first.id, f.alice, tiedBid);
    await f.reveal(first.id, f.bob, tiedBid);
    await f.reveal(second.id, f.bob, tiedBid);
    await f.reveal(second.id, f.alice, tiedBid);

    assert.equal(getAddress((await f.house.read.getHighestBid([first.id]))[0]), lower);
    assert.equal(getAddress((await f.house.read.getHighestBid([second.id]))[0]), lower);
  });

  it("attack 11: someone copying a pending reveal transaction gains nothing", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    const alice = f.addressOf(f.alice);
    const copiedData = encodeFunctionData({
      abi: f.house.abi,
      functionName: "revealBid",
      args: [id, ALICE_BID, saltFor(alice)],
    });

    // The outsider has no commitment. Bob has one, but it is not for Alice's values.
    await f.assertions.revertWithCustomError(
      f.outsider.sendTransaction({ to: f.contractAddress, data: copiedData }),
      f.house,
      "NoCommitment",
    );
    await f.assertions.revertWithCustomError(
      f.bob.sendTransaction({ to: f.contractAddress, data: copiedData }),
      f.house,
      "InvalidReveal",
    );

    assert.equal((await f.house.read.getBidderStatus([id, f.addressOf(f.bob)])).revealed, false);
    await f.reveal(id, f.alice, ALICE_BID);
    assert.equal(getAddress((await f.house.read.getHighestBid([id]))[0]), alice);
  });

  it("attack 12: a winner who does not pay loses their deposit to the seller", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await f.time.increaseTo(paymentDeadline);
    await f.house.write.declareDefault([id], { account: f.outsider.account });

    assert.equal(await f.house.read.getPhase([id]), Phase.Defaulted);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([id], { account: f.alice.account, value: ALICE_BID - DEPOSIT }),
      f.house,
      "NoPaymentDue",
    );
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.alice.account }),
      f.house,
      "WinnerCannotRefund",
    );
  });

  it("attack 13: the seller trying to bid fails", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    await f.assertions.revertWithCustomError(f.commit(id, f.seller, ALICE_BID), f.house, "SellerCannotBid");
  });

  it("attack 14: with no bids above the reserve, nobody wins and every revealer is refunded", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    const lowBid = RESERVE - 1n;
    await f.commit(auction.id, f.alice, lowBid);
    await f.commit(auction.id, f.bob, lowBid - 1n);
    await f.time.increaseTo(auction.commitDeadline);
    await f.reveal(auction.id, f.alice, lowBid);
    await f.reveal(auction.id, f.bob, lowBid - 1n);
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);

    assert.equal(await f.house.read.getPhase([auction.id]), Phase.NoWinner);
    for (const bidder of [f.alice, f.bob]) {
      await f.assertions.balancesHaveChanged(
        f.house.write.withdrawRefund([auction.id], { account: bidder.account }),
        [{ address: f.addressOf(bidder), amount: DEPOSIT }],
      );
    }
    assert.equal(await f.publicClient.getBalance({ address: f.contractAddress }), 0n);
  });
});
