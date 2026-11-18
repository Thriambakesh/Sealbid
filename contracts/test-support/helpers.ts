import { network } from "hardhat";
import { getAddress, keccak256, parseEther, type Address, type Hex } from "viem";
import { computeCommitment } from "../../shared/commitment.js";

export const DEPOSIT = parseEther("1");
export const RESERVE = parseEther("1.5");
export const PAYMENT_WINDOW = 3600n;
export const COMMIT_PERIOD = 1000n;
export const REVEAL_PERIOD = 1000n;
export const DESCRIPTION = "Test item";

export const ALICE_BID = parseEther("3");
export const BOB_BID = parseEther("2");
export const CAROL_BID = parseEther("4");

// These numbers follow the order of the enums in the contract.
export const Status = { Open: 0, NoWinner: 1, AwaitingPayment: 2, Paid: 3, Defaulted: 4 } as const;
export const Phase = {
  Commit: 0,
  Reveal: 1,
  AwaitingFinalize: 2,
  AwaitingPayment: 3,
  PaymentOverdue: 4,
  Paid: 5,
  Defaulted: 6,
  NoWinner: 7,
} as const;

export type AuctionParams = {
  commitDeadline: bigint;
  revealDeadline: bigint;
  deposit: bigint;
  reservePrice: bigint;
  paymentWindow: bigint;
  description: string;
};

// A repeatable salt for tests. The real frontend uses random bytes.
export function saltFor(bidder: Address): Hex {
  return keccak256(bidder);
}

export async function deployFixture() {
  const { viem, networkHelpers } = await network.create();
  const wallets = await viem.getWalletClients();
  const [seller, alice, bob, carol, outsider] = wallets;
  const publicClient = await viem.getPublicClient();
  const house = await viem.deployContract("SealBidAuctionHouse");
  const chainId = BigInt(await publicClient.getChainId());
  const contractAddress = getAddress(house.address);
  const time = networkHelpers.time;
  const assertions = viem.assertions;

  type Actor = typeof seller;
  const addressOf = (actor: Actor) => getAddress(actor.account.address);

  function commitmentFor(auctionId: bigint, bidder: Address, amount: bigint, salt = saltFor(bidder)) {
    return computeCommitment({ chainId, contractAddress, auctionId, bidder, bidAmount: amount, salt });
  }

  async function auctionParams(overrides: Partial<AuctionParams> = {}): Promise<AuctionParams> {
    const now = BigInt(await time.latest());
    return {
      commitDeadline: now + COMMIT_PERIOD,
      revealDeadline: now + COMMIT_PERIOD + REVEAL_PERIOD,
      deposit: DEPOSIT,
      reservePrice: RESERVE,
      paymentWindow: PAYMENT_WINDOW,
      description: DESCRIPTION,
      ...overrides,
    };
  }

  function sendCreate(params: AuctionParams, actor: Actor = seller) {
    return house.write.createAuction(
      [
        params.commitDeadline,
        params.revealDeadline,
        params.deposit,
        params.reservePrice,
        params.paymentWindow,
        params.description,
      ],
      { account: actor.account },
    );
  }

  async function createAuction(overrides: Partial<AuctionParams> = {}) {
    const params = await auctionParams(overrides);
    await sendCreate(params);
    return { id: await house.read.auctionCount(), ...params };
  }

  function commit(auctionId: bigint, actor: Actor, amount: bigint, value = DEPOSIT, salt?: Hex) {
    const commitment = commitmentFor(auctionId, addressOf(actor), amount, salt);
    return house.write.commitBid([auctionId, commitment], { account: actor.account, value });
  }

  function reveal(auctionId: bigint, actor: Actor, amount: bigint, salt?: Hex) {
    return house.write.revealBid([auctionId, amount, salt ?? saltFor(addressOf(actor))], {
      account: actor.account,
    });
  }

  // Alice, Bob and Carol have committed, and the reveal phase is open.
  async function auctionInReveal(overrides: Partial<AuctionParams> = {}) {
    const auction = await createAuction(overrides);
    await commit(auction.id, alice, ALICE_BID, auction.deposit);
    await commit(auction.id, bob, BOB_BID, auction.deposit);
    await commit(auction.id, carol, CAROL_BID, auction.deposit);
    await time.increaseTo(auction.commitDeadline);
    return auction;
  }

  // Alice and Bob have revealed. Carol has not, and the reveal phase is over
  // for every transaction sent from now on.
  async function auctionAfterReveal(overrides: Partial<AuctionParams> = {}) {
    const auction = await auctionInReveal(overrides);
    await reveal(auction.id, alice, ALICE_BID);
    await reveal(auction.id, bob, BOB_BID);
    await time.increaseTo(auction.revealDeadline);
    return auction;
  }

  // Alice has won, Bob has lost and Carol never revealed.
  async function finalizedAuction(overrides: Partial<AuctionParams> = {}) {
    const auction = await auctionAfterReveal(overrides);
    await house.write.finalize([auction.id]);
    return { ...auction, paymentDeadline: await house.read.getPaymentDeadline([auction.id]) };
  }

  async function paidAuction(overrides: Partial<AuctionParams> = {}) {
    const auction = await finalizedAuction(overrides);
    await house.write.payWinningBid([auction.id], {
      account: alice.account,
      value: ALICE_BID - auction.deposit,
    });
    return auction;
  }

  return {
    viem,
    time,
    assertions,
    publicClient,
    house,
    chainId,
    contractAddress,
    wallets,
    seller,
    alice,
    bob,
    carol,
    outsider,
    addressOf,
    commitmentFor,
    auctionParams,
    sendCreate,
    createAuction,
    commit,
    reveal,
    auctionInReveal,
    auctionAfterReveal,
    finalizedAuction,
    paidAuction,
  };
}
