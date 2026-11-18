import type { Address } from "viem";

export type RevealedBid = {
  bidder: Address;
  amount: bigint;
};

export type WinnerResult = {
  winner: Address | null;
  winningBid: bigint;
};

// Recomputes the auction result from public BidRevealed events, using the same
// rule as the contract: the bid must cover the reserve and the deposit, the
// highest bid wins, and a tie goes to the lower address.
export function recomputeWinner(
  bids: readonly RevealedBid[],
  reservePrice: bigint,
  deposit: bigint,
): WinnerResult {
  let winner: Address | null = null;
  let winningBid = 0n;

  for (const { bidder, amount } of bids) {
    if (amount < reservePrice || amount < deposit) continue;

    const isHigher = amount > winningBid;
    const winsTie =
      winner !== null && amount === winningBid && BigInt(bidder) < BigInt(winner);

    if (isHigher || winsTie) {
      winner = bidder;
      winningBid = amount;
    }
  }

  return { winner, winningBid };
}
