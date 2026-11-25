import { useState } from "react";
import { zeroAddress } from "viem";
import { recomputeWinner, type WinnerResult } from "../../../shared/winner";
import type { ContractEvent } from "../hooks/useAuctionData";
import { formatEth, sameAddress, shortAddress } from "../lib/format";
import type { AuctionDetails } from "./AuctionActions";

type Check = WinnerResult & { matches: boolean; revealCount: number };

function describeResult(result: WinnerResult) {
  return result.winner ? `${shortAddress(result.winner)} at ${formatEth(result.winningBid)}` : "no eligible bid";
}

type Props = {
  auction: AuctionDetails;
  events: readonly ContractEvent[];
  eventsLoaded: boolean;
};

export function VerifyWinner({ auction, events, eventsLoaded }: Props) {
  const [check, setCheck] = useState<Check | null>(null);
  const contractBidder = auction.highestBidder === zeroAddress ? null : auction.highestBidder;

  function verify() {
    const bids = events.flatMap((event) =>
      event.eventName === "BidRevealed" ? [{ bidder: event.args.bidder, amount: event.args.amount }] : [],
    );
    const result = recomputeWinner(bids, auction.reservePrice, auction.deposit);
    const sameBidder = result.winner === null ? contractBidder === null : sameAddress(result.winner, contractBidder ?? undefined);
    setCheck({ ...result, matches: sameBidder && result.winningBid === auction.highestBid, revealCount: bids.length });
  }

  return (
    <section className="panel" aria-labelledby="verify-title">
      <h2 id="verify-title">Verify the result</h2>
      <p>Recalculate the highest bid in this browser from the public reveal events.</p>
      <button type="button" className="button-quiet" onClick={verify} disabled={!eventsLoaded}>
        Verify winner
      </button>
      {!eventsLoaded && <p className="help">The button is available once the event log has loaded.</p>}
      {check && (
        <p className={check.matches ? "notice notice-success" : "notice notice-error"} role="status">
          <strong>{check.matches ? "Matches the contract." : "Does not match the contract."}</strong>{" "}
          {check.revealCount} {check.revealCount === 1 ? "reveal" : "reveals"} checked. Recalculated:{" "}
          {describeResult(check)}. Contract: {describeResult({ winner: contractBidder, winningBid: auction.highestBid })}.
        </p>
      )}
    </section>
  );
}
