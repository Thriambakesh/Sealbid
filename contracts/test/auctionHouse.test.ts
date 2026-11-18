import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, parseEther, zeroAddress, zeroHash, type Address } from "viem";
import {
  ALICE_BID,
  BOB_BID,
  CAROL_BID,
  DEPOSIT,
  DESCRIPTION,
  PAYMENT_WINDOW,
  Phase,
  RESERVE,
  Status,
  deployFixture,
  saltFor,
} from "../test-support/helpers.js";

const fakeAddress = (n: number): Address => getAddress(`0x${(n + 1).toString(16).padStart(40, "0")}`);

describe("createAuction", () => {
  it("stores every parameter, makes the caller the seller and emits AuctionCreated", async () => {
    const f = await deployFixture();
    const params = await f.auctionParams();

    await f.assertions.emitWithArgs(f.sendCreate(params), f.house, "AuctionCreated", [
      1n,
      f.addressOf(f.seller),
      params.commitDeadline,
      params.revealDeadline,
      DEPOSIT,
      RESERVE,
      PAYMENT_WINDOW,
      DESCRIPTION,
    ]);

    const auction = await f.house.read.getAuction([1n]);
    assert.equal(getAddress(auction.seller), f.addressOf(f.seller));
    assert.equal(auction.commitDeadline, params.commitDeadline);
    assert.equal(auction.revealDeadline, params.revealDeadline);
    assert.equal(auction.deposit, DEPOSIT);
    assert.equal(auction.reservePrice, RESERVE);
    assert.equal(auction.paymentWindow, PAYMENT_WINDOW);
    assert.equal(auction.description, DESCRIPTION);
    assert.equal(auction.status, Status.Open);
  });

  it("gives each auction the next ID", async () => {
    const f = await deployFixture();
    assert.equal((await f.createAuction()).id, 1n);
    assert.equal((await f.createAuction()).id, 2n);
    assert.equal(await f.house.read.auctionCount(), 2n);
  });

  it("allows a reserve price of zero", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction({ reservePrice: 0n });
    assert.equal((await f.house.read.getAuction([auction.id])).reservePrice, 0n);
  });

  it("accepts a commit deadline one second after the creation block", async () => {
    const f = await deployFixture();
    const now = BigInt(await f.time.latest());
    await f.time.setNextBlockTimestamp(now + 10n);
    await f.sendCreate(await f.auctionParams({ commitDeadline: now + 11n, revealDeadline: now + 12n }));
    assert.equal(await f.house.read.auctionCount(), 1n);
  });

  it("reverts with InvalidDeadlines when the commit deadline equals now", async () => {
    const f = await deployFixture();
    const now = BigInt(await f.time.latest());
    await f.time.setNextBlockTimestamp(now + 10n);
    const params = await f.auctionParams({ commitDeadline: now + 10n, revealDeadline: now + 20n });
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "InvalidDeadlines");
  });

  it("reverts with InvalidDeadlines when the commit deadline is in the past", async () => {
    const f = await deployFixture();
    const params = await f.auctionParams({ commitDeadline: 1n });
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "InvalidDeadlines");
  });

  it("reverts with InvalidDeadlines when the reveal deadline equals the commit deadline", async () => {
    const f = await deployFixture();
    const base = await f.auctionParams();
    const params = { ...base, revealDeadline: base.commitDeadline };
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "InvalidDeadlines");
  });

  it("reverts with InvalidDeadlines when the reveal deadline is before the commit deadline", async () => {
    const f = await deployFixture();
    const base = await f.auctionParams();
    const params = { ...base, revealDeadline: base.commitDeadline - 1n };
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "InvalidDeadlines");
  });

  it("reverts with InvalidDeposit when the deposit is zero", async () => {
    const f = await deployFixture();
    const params = await f.auctionParams({ deposit: 0n });
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "InvalidDeposit");
  });

  it("reverts with InvalidPaymentWindow when the window is zero", async () => {
    const f = await deployFixture();
    const params = await f.auctionParams({ paymentWindow: 0n });
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "InvalidPaymentWindow");
  });

  it("accepts a description of exactly 256 bytes", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction({ description: "x".repeat(256) });
    assert.equal((await f.house.read.getAuction([auction.id])).description.length, 256);
  });

  it("reverts with DescriptionTooLong at 257 bytes", async () => {
    const f = await deployFixture();
    const params = await f.auctionParams({ description: "x".repeat(257) });
    await f.assertions.revertWithCustomError(f.sendCreate(params), f.house, "DescriptionTooLong");
  });
});

describe("commitBid", () => {
  it("stores a first commitment, takes the deposit and emits BidCommitted", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    const alice = f.addressOf(f.alice);
    const commitment = f.commitmentFor(id, alice, ALICE_BID);

    await f.assertions.emitWithArgs(f.commit(id, f.alice, ALICE_BID), f.house, "BidCommitted", [
      id,
      alice,
      commitment,
      false,
    ]);

    assert.equal((await f.house.read.getBidderStatus([id, alice])).commitment, commitment);
    assert.equal(await f.publicClient.getBalance({ address: f.contractAddress }), DEPOSIT);
  });

  it("replaces a commitment before the deadline without taking more ETH", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    const alice = f.addressOf(f.alice);
    await f.commit(id, f.alice, ALICE_BID);
    const replacement = f.commitmentFor(id, alice, BOB_BID);

    await f.assertions.emitWithArgs(f.commit(id, f.alice, BOB_BID, 0n), f.house, "BidCommitted", [
      id,
      alice,
      replacement,
      true,
    ]);

    assert.equal((await f.house.read.getBidderStatus([id, alice])).commitment, replacement);
    assert.equal(await f.publicClient.getBalance({ address: f.contractAddress }), DEPOSIT);
  });

  it("accepts a commit at exactly T1", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.time.setNextBlockTimestamp(auction.commitDeadline);
    await f.commit(auction.id, f.alice, ALICE_BID);
    const status = await f.house.read.getBidderStatus([auction.id, f.addressOf(f.alice)]);
    assert.notEqual(status.commitment, zeroHash);
  });

  it("reverts with CommitPhaseOver at T1+1", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.time.setNextBlockTimestamp(auction.commitDeadline + 1n);
    await f.assertions.revertWithCustomError(
      f.commit(auction.id, f.alice, ALICE_BID),
      f.house,
      "CommitPhaseOver",
    );
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.commit(99n, f.alice, ALICE_BID), f.house, "AuctionNotFound");
  });

  it("reverts with SellerCannotBid for the seller", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    await f.assertions.revertWithCustomError(f.commit(id, f.seller, ALICE_BID), f.house, "SellerCannotBid");
  });

  it("reverts with InvalidCommitment for a zero commitment", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    await f.assertions.revertWithCustomError(
      f.house.write.commitBid([id, zeroHash], { account: f.alice.account, value: DEPOSIT }),
      f.house,
      "InvalidCommitment",
    );
  });

  for (const [name, value] of [
    ["no ETH", 0n],
    ["too little ETH", DEPOSIT - 1n],
    ["too much ETH", DEPOSIT + 1n],
  ] as const) {
    it(`reverts with IncorrectDeposit when a first commit sends ${name}`, async () => {
      const f = await deployFixture();
      const { id } = await f.createAuction();
      await f.assertions.revertWithCustomErrorWithArgs(
        f.commit(id, f.alice, ALICE_BID, value),
        f.house,
        "IncorrectDeposit",
        [DEPOSIT, value],
      );
    });
  }

  it("reverts with IncorrectDeposit when a replacement sends ETH", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    await f.commit(id, f.alice, ALICE_BID);
    await f.assertions.revertWithCustomErrorWithArgs(
      f.commit(id, f.alice, BOB_BID, 1n),
      f.house,
      "IncorrectDeposit",
      [0n, 1n],
    );
  });
});

describe("revealBid", () => {
  it("records the bid, updates the highest bid and emits BidRevealed", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    const alice = f.addressOf(f.alice);

    await f.assertions.emitWithArgs(f.reveal(id, f.alice, ALICE_BID), f.house, "BidRevealed", [
      id,
      alice,
      ALICE_BID,
      true,
    ]);

    const status = await f.house.read.getBidderStatus([id, alice]);
    assert.equal(status.revealed, true);
    assert.equal(status.amount, ALICE_BID);
    const [bidder, amount] = await f.house.read.getHighestBid([id]);
    assert.equal(getAddress(bidder), alice);
    assert.equal(amount, ALICE_BID);
  });

  it("replaces the highest bid when a higher bid is revealed", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    await f.reveal(id, f.bob, BOB_BID);
    await f.reveal(id, f.alice, ALICE_BID);
    const [bidder, amount] = await f.house.read.getHighestBid([id]);
    assert.equal(getAddress(bidder), f.addressOf(f.alice));
    assert.equal(amount, ALICE_BID);
  });

  it("keeps the highest bid when a lower bid is revealed", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    const bob = f.addressOf(f.bob);
    await f.reveal(id, f.alice, ALICE_BID);

    await f.assertions.emitWithArgs(f.reveal(id, f.bob, BOB_BID), f.house, "BidRevealed", [
      id,
      bob,
      BOB_BID,
      false,
    ]);

    const [, amount] = await f.house.read.getHighestBid([id]);
    assert.equal(amount, ALICE_BID);
  });

  it("uses the replacement commitment, not the original", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.commit(auction.id, f.alice, BOB_BID, 0n);
    await f.time.increaseTo(auction.commitDeadline);

    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.alice, ALICE_BID),
      f.house,
      "InvalidReveal",
    );
    await f.reveal(auction.id, f.alice, BOB_BID);
  });

  it("accepts a bid equal to the reserve when it covers the deposit", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.commit(auction.id, f.alice, RESERVE);
    await f.time.increaseTo(auction.commitDeadline);
    await f.reveal(auction.id, f.alice, RESERVE);
    assert.equal((await f.house.read.getHighestBid([auction.id]))[1], RESERVE);
  });

  it("records a bid below the reserve without making it the highest", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    const lowBid = RESERVE - 1n;
    await f.commit(auction.id, f.alice, lowBid);
    await f.time.increaseTo(auction.commitDeadline);
    await f.reveal(auction.id, f.alice, lowBid);

    const status = await f.house.read.getBidderStatus([auction.id, f.addressOf(f.alice)]);
    assert.equal(status.revealed, true);
    assert.equal((await f.house.read.getHighestBid([auction.id]))[1], 0n);
  });

  it("does not let a bid below the deposit win when the reserve is zero", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction({ reservePrice: 0n });
    const lowBid = DEPOSIT - 1n;
    await f.commit(auction.id, f.alice, lowBid);
    await f.time.increaseTo(auction.commitDeadline);
    await f.reveal(auction.id, f.alice, lowBid);
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);

    assert.equal(await f.house.read.getPhase([auction.id]), Phase.NoWinner);
    await f.assertions.balancesHaveChanged(
      f.house.write.withdrawRefund([auction.id], { account: f.alice.account }),
      [{ address: f.addressOf(f.alice), amount: DEPOSIT }],
    );
  });

  it("reverts with RevealNotStarted at exactly T1", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.time.setNextBlockTimestamp(auction.commitDeadline);
    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.alice, ALICE_BID),
      f.house,
      "RevealNotStarted",
    );
  });

  it("accepts a reveal at T1+1", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.time.setNextBlockTimestamp(auction.commitDeadline + 1n);
    await f.reveal(auction.id, f.alice, ALICE_BID);
    const status = await f.house.read.getBidderStatus([auction.id, f.addressOf(f.alice)]);
    assert.equal(status.revealed, true);
  });

  it("accepts a reveal at exactly T2", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.setNextBlockTimestamp(auction.revealDeadline);
    await f.reveal(auction.id, f.alice, ALICE_BID);
    const status = await f.house.read.getBidderStatus([auction.id, f.addressOf(f.alice)]);
    assert.equal(status.revealed, true);
  });

  it("reverts with RevealPhaseOver at T2+1", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.setNextBlockTimestamp(auction.revealDeadline + 1n);
    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.alice, ALICE_BID),
      f.house,
      "RevealPhaseOver",
    );
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.reveal(99n, f.alice, ALICE_BID), f.house, "AuctionNotFound");
  });

  it("reverts with NoCommitment for an address that did not commit", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    await f.assertions.revertWithCustomError(f.reveal(id, f.outsider, ALICE_BID), f.house, "NoCommitment");
  });

  it("reverts with AlreadyRevealed on a second reveal", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    await f.reveal(id, f.alice, ALICE_BID);
    await f.assertions.revertWithCustomError(f.reveal(id, f.alice, ALICE_BID), f.house, "AlreadyRevealed");
  });

  it("reverts with InvalidReveal for a wrong bid and allows a retry", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    await f.assertions.revertWithCustomError(f.reveal(id, f.alice, ALICE_BID + 1n), f.house, "InvalidReveal");
    await f.reveal(id, f.alice, ALICE_BID);
  });
});

describe("finalize", () => {
  it("fixes the winner, starts the payment window and emits AuctionFinalized", async () => {
    const f = await deployFixture();
    const auction = await f.auctionAfterReveal();
    const finalizeAt = auction.revealDeadline + 5n;
    await f.time.setNextBlockTimestamp(finalizeAt);

    await f.assertions.emitWithArgs(
      f.house.write.finalize([auction.id], { account: f.outsider.account }),
      f.house,
      "AuctionFinalized",
      [auction.id, f.addressOf(f.alice), ALICE_BID],
    );

    const stored = await f.house.read.getAuction([auction.id]);
    assert.equal(stored.status, Status.AwaitingPayment);
    assert.equal(stored.finalizedAt, finalizeAt);
    assert.equal(await f.house.read.getPaymentDeadline([auction.id]), finalizeAt + PAYMENT_WINDOW);
  });

  it("records no winner when nobody committed", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.time.increaseTo(auction.revealDeadline);

    await f.assertions.emitWithArgs(f.house.write.finalize([auction.id]), f.house, "AuctionFinalized", [
      auction.id,
      zeroAddress,
      0n,
    ]);
    assert.equal((await f.house.read.getAuction([auction.id])).status, Status.NoWinner);
  });

  it("reverts with RevealNotOver at exactly T2", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.setNextBlockTimestamp(auction.revealDeadline);
    await f.assertions.revertWithCustomError(f.house.write.finalize([auction.id]), f.house, "RevealNotOver");
  });

  it("succeeds at T2+1", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.setNextBlockTimestamp(auction.revealDeadline + 1n);
    await f.house.write.finalize([auction.id]);
    assert.equal((await f.house.read.getAuction([auction.id])).finalizedAt, auction.revealDeadline + 1n);
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.house.write.finalize([99n]), f.house, "AuctionNotFound");
  });

  it("reverts with AlreadyFinalized on a second call", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.assertions.revertWithCustomError(f.house.write.finalize([id]), f.house, "AlreadyFinalized");
  });
});

describe("payWinningBid", () => {
  it("takes winningBid minus deposit, credits the full bid and emits WinnerPaid", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    const value = ALICE_BID - DEPOSIT;

    await f.assertions.emitWithArgs(
      f.house.write.payWinningBid([id], { account: f.alice.account, value }),
      f.house,
      "WinnerPaid",
      [id, f.addressOf(f.alice), value],
    );

    assert.equal((await f.house.read.getAuction([id])).status, Status.Paid);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), ALICE_BID);
  });

  it("accepts a zero payment when the winning bid equals the deposit", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction({ reservePrice: 0n });
    await f.commit(auction.id, f.alice, DEPOSIT);
    await f.time.increaseTo(auction.commitDeadline);
    await f.reveal(auction.id, f.alice, DEPOSIT);
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);

    await f.house.write.payWinningBid([auction.id], { account: f.alice.account, value: 0n });
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
  });

  it("accepts payment at exactly the payment deadline", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await f.time.setNextBlockTimestamp(paymentDeadline);
    await f.house.write.payWinningBid([id], { account: f.alice.account, value: ALICE_BID - DEPOSIT });
    assert.equal((await f.house.read.getAuction([id])).status, Status.Paid);
  });

  it("reverts with PaymentWindowOver one second after the deadline", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await f.time.setNextBlockTimestamp(paymentDeadline + 1n);
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([id], { account: f.alice.account, value: ALICE_BID - DEPOSIT }),
      f.house,
      "PaymentWindowOver",
    );
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.house.write.payWinningBid([99n]), f.house, "AuctionNotFound");
  });

  it("reverts with NotFinalized before finalize", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([id], { account: f.alice.account, value: ALICE_BID - DEPOSIT }),
      f.house,
      "NotFinalized",
    );
  });

  it("reverts with NoPaymentDue when there is no winner", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([auction.id], { account: f.alice.account }),
      f.house,
      "NoPaymentDue",
    );
  });

  it("reverts with NotWinner for another bidder", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([id], { account: f.bob.account, value: ALICE_BID - DEPOSIT }),
      f.house,
      "NotWinner",
    );
  });

  it("reverts with IncorrectPayment for the wrong amount", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    const expected = ALICE_BID - DEPOSIT;
    await f.assertions.revertWithCustomErrorWithArgs(
      f.house.write.payWinningBid([id], { account: f.alice.account, value: expected - 1n }),
      f.house,
      "IncorrectPayment",
      [expected, expected - 1n],
    );
  });
});

describe("declareDefault", () => {
  it("credits the deposit to the seller and emits WinnerDefaulted", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await f.time.setNextBlockTimestamp(paymentDeadline + 1n);

    await f.assertions.emitWithArgs(
      f.house.write.declareDefault([id], { account: f.outsider.account }),
      f.house,
      "WinnerDefaulted",
      [id, f.addressOf(f.alice), DEPOSIT],
    );

    assert.equal((await f.house.read.getAuction([id])).status, Status.Defaulted);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
  });

  it("reverts with PaymentWindowOpen at exactly the payment deadline", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await f.time.setNextBlockTimestamp(paymentDeadline);
    await f.assertions.revertWithCustomError(f.house.write.declareDefault([id]), f.house, "PaymentWindowOpen");
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.house.write.declareDefault([99n]), f.house, "AuctionNotFound");
  });

  it("reverts with NotFinalized before finalize", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    await f.assertions.revertWithCustomError(f.house.write.declareDefault([id]), f.house, "NotFinalized");
  });

  it("reverts with NoPaymentDue after the winner has paid", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.paidAuction();
    await f.time.increaseTo(paymentDeadline);
    await f.assertions.revertWithCustomError(f.house.write.declareDefault([id]), f.house, "NoPaymentDue");
  });

  it("reverts with NoPaymentDue on a second default", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    await f.time.increaseTo(paymentDeadline);
    await f.house.write.declareDefault([id]);
    await f.assertions.revertWithCustomError(f.house.write.declareDefault([id]), f.house, "NoPaymentDue");
  });
});

describe("withdrawRefund", () => {
  it("returns the deposit to a losing revealer and emits RefundWithdrawn", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    const bob = f.addressOf(f.bob);

    await f.assertions.balancesHaveChanged(f.house.write.withdrawRefund([id], { account: f.bob.account }), [
      { address: bob, amount: DEPOSIT },
      { address: f.contractAddress, amount: -DEPOSIT },
    ]);
    assert.equal((await f.house.read.getBidderStatus([id, bob])).refunded, true);
  });

  it("emits RefundWithdrawn with the bidder and amount", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.assertions.emitWithArgs(
      f.house.write.withdrawRefund([id], { account: f.bob.account }),
      f.house,
      "RefundWithdrawn",
      [id, f.addressOf(f.bob), DEPOSIT],
    );
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.house.write.withdrawRefund([99n]), f.house, "AuctionNotFound");
  });

  it("reverts with NotFinalized before finalize", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.bob.account }),
      f.house,
      "NotFinalized",
    );
  });

  it("reverts with NotRevealed for an address that never committed", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.outsider.account }),
      f.house,
      "NotRevealed",
    );
  });

  it("reverts with AlreadyRefunded on a second refund", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    await f.house.write.withdrawRefund([id], { account: f.bob.account });
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.bob.account }),
      f.house,
      "AlreadyRefunded",
    );
  });

  it("reverts with TransferFailed when the bidder rejects ETH, then can succeed", async () => {
    const f = await deployFixture();
    const attacker = await f.viem.deployContract("ReentrancyAttacker", [f.house.address]);
    const attackerAddress = getAddress(attacker.address);
    const auction = await f.createAuction();
    await attacker.write.commitBid([auction.id, f.commitmentFor(auction.id, attackerAddress, BOB_BID)], {
      value: DEPOSIT,
    });
    await f.commit(auction.id, f.alice, ALICE_BID);
    await f.time.increaseTo(auction.commitDeadline);
    await attacker.write.revealBid([auction.id, BOB_BID, saltFor(attackerAddress)]);
    await f.reveal(auction.id, f.alice, ALICE_BID);
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);

    await attacker.write.setMode([3, auction.id]);
    await f.assertions.revertWithCustomError(
      attacker.write.withdrawRefund([auction.id]),
      f.house,
      "TransferFailed",
    );
    assert.equal((await f.house.read.getBidderStatus([auction.id, attackerAddress])).refunded, false);

    await attacker.write.setMode([0, auction.id]);
    await attacker.write.withdrawRefund([auction.id]);
    assert.equal((await f.house.read.getBidderStatus([auction.id, attackerAddress])).refunded, true);
  });
});

describe("claimForfeits", () => {
  it("credits the deposit of a bidder who never revealed and emits ForfeitClaimed", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    const carol = f.addressOf(f.carol);

    await f.assertions.emitWithArgs(
      f.house.write.claimForfeits([id, [carol]], { account: f.seller.account }),
      f.house,
      "ForfeitClaimed",
      [id, carol, DEPOSIT],
    );

    assert.equal((await f.house.read.getBidderStatus([id, carol])).forfeited, true);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
  });

  it("succeeds at T2+1", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.setNextBlockTimestamp(auction.revealDeadline + 1n);
    await f.house.write.claimForfeits([auction.id, [f.addressOf(f.carol)]]);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
  });

  it("skips revealers, non-bidders, duplicates and earlier claims", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    const list = [
      f.addressOf(f.alice),
      f.addressOf(f.outsider),
      f.addressOf(f.carol),
      f.addressOf(f.carol),
    ];

    await f.house.write.claimForfeits([id, list]);
    await f.house.write.claimForfeits([id, list]);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), DEPOSIT);
  });

  it("accepts exactly 100 addresses", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    await f.house.write.claimForfeits([id, Array.from({ length: 100 }, (_, i) => fakeAddress(i))]);
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), 0n);
  });

  it("reverts with TooManyBidders at 101 addresses", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    await f.assertions.revertWithCustomError(
      f.house.write.claimForfeits([id, Array.from({ length: 101 }, (_, i) => fakeAddress(i))]),
      f.house,
      "TooManyBidders",
    );
  });

  it("reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.house.write.claimForfeits([99n, []]), f.house, "AuctionNotFound");
  });

  it("reverts with NotSeller for anyone else", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionAfterReveal();
    await f.assertions.revertWithCustomError(
      f.house.write.claimForfeits([id, [f.addressOf(f.carol)]], { account: f.outsider.account }),
      f.house,
      "NotSeller",
    );
  });

  it("reverts with RevealNotOver at exactly T2", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.setNextBlockTimestamp(auction.revealDeadline);
    await f.assertions.revertWithCustomError(
      f.house.write.claimForfeits([auction.id, [f.addressOf(f.carol)]]),
      f.house,
      "RevealNotOver",
    );
  });
});

describe("withdrawProceeds", () => {
  it("sends the credited ETH, clears the balance and emits ProceedsWithdrawn", async () => {
    const f = await deployFixture();
    await f.paidAuction();
    const seller = f.addressOf(f.seller);

    await f.assertions.emitWithArgs(f.house.write.withdrawProceeds(), f.house, "ProceedsWithdrawn", [
      seller,
      ALICE_BID,
    ]);
    assert.equal(await f.house.read.proceeds([seller]), 0n);
  });

  it("changes the seller and contract balances by the credited amount", async () => {
    const f = await deployFixture();
    await f.paidAuction();
    await f.assertions.balancesHaveChanged(f.house.write.withdrawProceeds(), [
      { address: f.addressOf(f.seller), amount: ALICE_BID },
      { address: f.contractAddress, amount: -ALICE_BID },
    ]);
  });

  it("combines proceeds from several auctions", async () => {
    const f = await deployFixture();
    const first = await f.paidAuction();
    await f.house.write.claimForfeits([first.id, [f.addressOf(f.carol)]]);
    await f.paidAuction();
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), 2n * ALICE_BID + DEPOSIT);
  });

  it("reverts with NothingToWithdraw when no ETH is credited", async () => {
    const f = await deployFixture();
    await f.assertions.revertWithCustomError(f.house.write.withdrawProceeds(), f.house, "NothingToWithdraw");
  });

  it("reverts with TransferFailed when the seller rejects ETH", async () => {
    const f = await deployFixture();
    const attacker = await f.viem.deployContract("ReentrancyAttacker", [f.house.address]);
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
    await attacker.write.setMode([3, 1n]);

    await f.assertions.revertWithCustomError(attacker.write.withdrawProceeds(), f.house, "TransferFailed");
    assert.equal(await f.house.read.proceeds([getAddress(attacker.address)]), ALICE_BID);
  });
});

describe("view functions", () => {
  it("getPhase moves through commit, reveal and finalize at the exact boundaries", async () => {
    const f = await deployFixture();
    const auction = await f.createAuction();
    assert.equal(await f.house.read.getPhase([auction.id]), Phase.Commit);

    await f.time.increaseTo(auction.commitDeadline);
    assert.equal(await f.house.read.getPhase([auction.id]), Phase.Commit);
    await f.time.increaseTo(auction.commitDeadline + 1n);
    assert.equal(await f.house.read.getPhase([auction.id]), Phase.Reveal);
    await f.time.increaseTo(auction.revealDeadline);
    assert.equal(await f.house.read.getPhase([auction.id]), Phase.Reveal);
    await f.time.increaseTo(auction.revealDeadline + 1n);
    assert.equal(await f.house.read.getPhase([auction.id]), Phase.AwaitingFinalize);
  });

  it("getPhase reports awaiting payment, then payment overdue", async () => {
    const f = await deployFixture();
    const { id, paymentDeadline } = await f.finalizedAuction();
    assert.equal(await f.house.read.getPhase([id]), Phase.AwaitingPayment);
    await f.time.increaseTo(paymentDeadline);
    assert.equal(await f.house.read.getPhase([id]), Phase.AwaitingPayment);
    await f.time.increaseTo(paymentDeadline + 1n);
    assert.equal(await f.house.read.getPhase([id]), Phase.PaymentOverdue);
  });

  it("getPhase reports paid, defaulted and no winner", async () => {
    const f = await deployFixture();
    const paid = await f.paidAuction();
    assert.equal(await f.house.read.getPhase([paid.id]), Phase.Paid);

    const defaulted = await f.finalizedAuction();
    await f.time.increaseTo(defaulted.paymentDeadline);
    await f.house.write.declareDefault([defaulted.id]);
    assert.equal(await f.house.read.getPhase([defaulted.id]), Phase.Defaulted);

    const empty = await f.createAuction();
    await f.time.increaseTo(empty.revealDeadline);
    await f.house.write.finalize([empty.id]);
    assert.equal(await f.house.read.getPhase([empty.id]), Phase.NoWinner);
  });

  it("getPaymentDeadline is zero before finalize", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    assert.equal(await f.house.read.getPaymentDeadline([id]), 0n);
  });

  it("every auction view reverts with AuctionNotFound for an unknown auction", async () => {
    const f = await deployFixture();
    const bidder = f.addressOf(f.alice);
    const reads = [
      () => f.house.read.getAuction([99n]),
      () => f.house.read.getPhase([99n]),
      () => f.house.read.getBidderStatus([99n, bidder]),
      () => f.house.read.getHighestBid([99n]),
      () => f.house.read.getPaymentDeadline([99n]),
    ];
    for (const read of reads) {
      await f.assertions.revertWithCustomError(read(), f.house, "AuctionNotFound");
    }
  });
});

describe("complete auction accounting", () => {
  it("pays out every wei and leaves the contract empty", async () => {
    const f = await deployFixture();
    const { id } = await f.paidAuction();
    await f.house.write.withdrawRefund([id], { account: f.bob.account });
    await f.house.write.claimForfeits([id, [f.addressOf(f.carol)]]);

    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), ALICE_BID + DEPOSIT);
    await f.house.write.withdrawProceeds();
    assert.equal(await f.publicClient.getBalance({ address: f.contractAddress }), 0n);
  });

  it("keeps Carol's unrevealed bid out of the result", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    const [winner, winningBid] = await f.house.read.getHighestBid([id]);
    assert.equal(getAddress(winner), f.addressOf(f.alice));
    assert.equal(winningBid, ALICE_BID);
    assert.ok(CAROL_BID > winningBid);
  });

  it("uses bids in ETH amounts larger than the deposit without rounding", async () => {
    const f = await deployFixture();
    const bid = parseEther("1.234567890123456789");
    const auction = await f.createAuction({ reservePrice: 0n });
    await f.commit(auction.id, f.alice, bid);
    await f.time.increaseTo(auction.commitDeadline);
    await f.reveal(auction.id, f.alice, bid);
    await f.time.increaseTo(auction.revealDeadline);
    await f.house.write.finalize([auction.id]);
    await f.house.write.payWinningBid([auction.id], { account: f.alice.account, value: bid - DEPOSIT });
    assert.equal(await f.house.read.proceeds([f.addressOf(f.seller)]), bid);
  });
});
