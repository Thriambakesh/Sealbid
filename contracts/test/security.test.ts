import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import {
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  numberToHex,
  pad,
  parseEther,
  recoverTransactionAddress,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { recomputeWinner } from "../../shared/winner.js";
import { ALICE_BID, BOB_BID, CAROL_BID, DEPOSIT, RESERVE, deployFixture, saltFor } from "../test-support/helpers.js";

async function revealedBidsFromEvents(f: Awaited<ReturnType<typeof deployFixture>>, auctionId: bigint) {
  const events = await f.house.getEvents.BidRevealed({ auctionId }, { fromBlock: 0n });
  return events.map((event) => ({
    bidder: getAddress(event.args.bidder!),
    amount: event.args.amount!,
  }));
}

describe("security properties", () => {
  it("confidentiality: a commit exposes neither the bid in its data nor through its value", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    const encodedBid = pad(numberToHex(ALICE_BID)).slice(2);

    const aliceHash = await f.commit(id, f.alice, ALICE_BID);
    const bobHash = await f.commit(id, f.bob, BOB_BID);
    const aliceTx = await f.publicClient.getTransaction({ hash: aliceHash });
    const bobTx = await f.publicClient.getTransaction({ hash: bobHash });

    assert.equal(aliceTx.input.includes(encodedBid), false);
    assert.equal(aliceTx.value, bobTx.value);

    const status = await f.house.read.getBidderStatus([id, f.addressOf(f.alice)]);
    assert.equal(status.amount, 0n);
    assert.equal((await f.house.read.getHighestBid([id]))[1], 0n);
  });

  it("confidentiality: guessing a bid without the salt does not match the commitment", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    const alice = f.addressOf(f.alice);
    await f.commit(id, f.alice, ALICE_BID);
    const { commitment } = await f.house.read.getBidderStatus([id, alice]);

    const wrongSalt = saltFor(f.addressOf(f.outsider));
    assert.notEqual(await f.house.read.computeCommitment([id, alice, ALICE_BID, wrongSalt]), commitment);
  });

  it("integrity: a commitment cannot be replaced after T1 or revealed as another bid", async () => {
    const f = await deployFixture();
    const auction = await f.auctionInReveal();
    await f.time.increaseTo(auction.commitDeadline + 1n);

    await f.assertions.revertWithCustomError(
      f.commit(auction.id, f.alice, CAROL_BID, 0n),
      f.house,
      "CommitPhaseOver",
    );
    await f.assertions.revertWithCustomError(
      f.reveal(auction.id, f.alice, CAROL_BID),
      f.house,
      "InvalidReveal",
    );
  });

  it("authentication: only the committing address can reveal its bid", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    const alice = f.addressOf(f.alice);

    await f.assertions.revertWithCustomError(
      f.reveal(id, f.bob, ALICE_BID, saltFor(alice)),
      f.house,
      "InvalidReveal",
    );
    await f.reveal(id, f.alice, ALICE_BID);
    assert.equal((await f.house.read.getBidderStatus([id, alice])).revealed, true);
  });

  it("authorization: seller-only, winner-only and bidder-only actions reject other callers", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();

    await f.assertions.revertWithCustomError(
      f.house.write.claimForfeits([id, [f.addressOf(f.carol)]], { account: f.alice.account }),
      f.house,
      "NotSeller",
    );
    await f.assertions.revertWithCustomError(
      f.house.write.payWinningBid([id], { account: f.bob.account, value: ALICE_BID - DEPOSIT }),
      f.house,
      "NotWinner",
    );
    await f.assertions.revertWithCustomError(
      f.house.write.withdrawRefund([id], { account: f.seller.account }),
      f.house,
      "NotRevealed",
    );
  });

  it("non-repudiation: a commit is signed by the bidder and recorded in an event", async () => {
    const f = await deployFixture();
    const { id } = await f.createAuction();
    const account = privateKeyToAccount(generatePrivateKey());
    await f.alice.sendTransaction({ to: account.address, value: parseEther("5") });

    const commitment = f.commitmentFor(id, getAddress(account.address), BOB_BID);
    const fees = await f.publicClient.estimateFeesPerGas();
    const signed = await account.signTransaction({
      type: "eip1559",
      chainId: Number(f.chainId),
      nonce: 0,
      to: f.contractAddress,
      value: DEPOSIT,
      gas: 200_000n,
      maxFeePerGas: fees.maxFeePerGas,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      data: encodeFunctionData({ abi: f.house.abi, functionName: "commitBid", args: [id, commitment] }),
    });

    const wallet = createWalletClient({
      chain: f.publicClient.chain,
      transport: custom({ request: (args) => f.publicClient.request(args as never) }),
    });
    const hash = await wallet.sendRawTransaction({ serializedTransaction: signed });
    await f.publicClient.waitForTransactionReceipt({ hash });

    const signer = await recoverTransactionAddress({
      serializedTransaction: signed as `0x02${string}`,
    });
    assert.equal(getAddress(signer), getAddress(account.address));

    const [event] = await f.house.getEvents.BidCommitted(
      { auctionId: id, bidder: account.address },
      { fromBlock: 0n },
    );
    assert.equal(event.transactionHash, hash);
    assert.equal(event.args.commitment, commitment);
  });

  it("verifiability: anyone can recompute the winner from public events", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    const bids = await revealedBidsFromEvents(f, id);
    const stored = await f.house.read.getAuction([id]);

    const result = recomputeWinner(bids, stored.reservePrice, stored.deposit);

    assert.equal(bids.length, 2);
    assert.equal(result.winner, getAddress(stored.highestBidder));
    assert.equal(result.winningBid, stored.highestBid);
  });

  it("verifiability: the recomputed result ignores bids below the reserve or deposit", () => {
    const low = getAddress("0x0000000000000000000000000000000000000001");
    const high = getAddress("0x0000000000000000000000000000000000000002");

    assert.deepEqual(
      recomputeWinner(
        [
          { bidder: low, amount: RESERVE - 1n },
          { bidder: high, amount: RESERVE },
        ],
        RESERVE,
        DEPOSIT,
      ),
      { winner: high, winningBid: RESERVE },
    );
    assert.deepEqual(recomputeWinner([{ bidder: low, amount: DEPOSIT - 1n }], 0n, DEPOSIT), {
      winner: null,
      winningBid: 0n,
    });
  });

  it("privacy: bidders are addresses, and a losing bid becomes public after reveal", async () => {
    const f = await deployFixture();
    const { id } = await f.finalizedAuction();
    const bids = await revealedBidsFromEvents(f, id);

    assert.deepEqual(bids.find((bid) => bid.bidder === f.addressOf(f.bob)), {
      bidder: f.addressOf(f.bob),
      amount: BOB_BID,
    });
    assert.equal(bids.some((bid) => bid.bidder === f.addressOf(f.carol)), false);
  });

  it("collusion guarantee 1: no bid value is available before that bidder reveals", async () => {
    const f = await deployFixture();
    const { id } = await f.auctionInReveal();
    await f.reveal(id, f.alice, ALICE_BID);

    assert.equal((await f.house.read.getBidderStatus([id, f.addressOf(f.bob)])).amount, 0n);
    assert.equal((await revealedBidsFromEvents(f, id)).length, 1);
  });

  it("collusion guarantee 2: a commitment is bound to its bidder and auction", async () => {
    const f = await deployFixture();
    const alice = f.addressOf(f.alice);
    const bob = f.addressOf(f.bob);
    const salt = saltFor(alice);
    const original = await f.house.read.computeCommitment([1n, alice, ALICE_BID, salt]);

    assert.notEqual(await f.house.read.computeCommitment([1n, bob, ALICE_BID, salt]), original);
    assert.notEqual(await f.house.read.computeCommitment([2n, alice, ALICE_BID, salt]), original);
  });

  it("collusion guarantee 2: a commitment is bound to its contract deployment", async () => {
    const f = await deployFixture();
    const otherHouse = await f.viem.deployContract("SealBidAuctionHouse");
    const alice = f.addressOf(f.alice);
    const salt = saltFor(alice);

    assert.notEqual(
      await f.house.read.computeCommitment([1n, alice, ALICE_BID, salt]),
      await otherHouse.read.computeCommitment([1n, alice, ALICE_BID, salt]),
    );
  });

  it("collusion guarantee 2: a commitment is bound to its chain", async () => {
    const f = await deployFixture();
    const otherChain = await network.create({ override: { chainId: 31338 } });
    const otherHouse = await otherChain.viem.deployContract("SealBidAuctionHouse");
    const alice = f.addressOf(f.alice);
    const salt = saltFor(alice);

    // Same deployer and nonce, so only the chain ID differs.
    assert.equal(getAddress(otherHouse.address), f.contractAddress);
    assert.notEqual(
      await f.house.read.computeCommitment([1n, alice, ALICE_BID, salt]),
      await otherHouse.read.computeCommitment([1n, alice, ALICE_BID, salt]),
    );
  });

  it("collusion guarantee 3: reveal order cannot change the recomputed tie winner", () => {
    const low = getAddress("0x0000000000000000000000000000000000000001");
    const high = getAddress("0x0000000000000000000000000000000000000002");
    const first = { bidder: low, amount: RESERVE };
    const second = { bidder: high, amount: RESERVE };

    assert.equal(recomputeWinner([first, second], RESERVE, DEPOSIT).winner, low);
    assert.equal(recomputeWinner([second, first], RESERVE, DEPOSIT).winner, low);
  });

  it("collusion guarantee 4: the contract exposes no administrator function", async () => {
    const f = await deployFixture();
    const stateChanging = f.house.abi
      .filter((item) => item.type === "function" && item.stateMutability !== "view")
      .map((item) => (item as { name: string }).name)
      .sort();

    assert.deepEqual(stateChanging, [
      "claimForfeits",
      "commitBid",
      "createAuction",
      "declareDefault",
      "finalize",
      "payWinningBid",
      "revealBid",
      "withdrawProceeds",
      "withdrawRefund",
    ]);
  });
});
