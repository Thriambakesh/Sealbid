import type { Address } from "viem";
import type { ContractEvent } from "../hooks/useAuctionData";
import { formatEth, sameAddress, shortAddress } from "../lib/format";

type Props = {
  events: readonly ContractEvent[];
  highestBidder: Address;
  revealOver: boolean;
};

// Each bid looks like a sealed security envelope until its owner reveals it.
export function BidList({ events, highestBidder, revealOver }: Props) {
  const bids = new Map<Address, bigint | null>();
  for (const event of events) {
    if (event.eventName === "BidCommitted" && !bids.has(event.args.bidder)) bids.set(event.args.bidder, null);
    if (event.eventName === "BidRevealed") bids.set(event.args.bidder, event.args.amount);
  }

  return (
    <section className="panel" aria-labelledby="bids-title">
      <h2 id="bids-title">Bids</h2>
      {bids.size === 0 ? (
        <p>No sealed bids yet.</p>
      ) : (
        <ul className="bid-list">
          {[...bids].map(([bidder, amount]) => (
            <li key={bidder}>
              <span title={bidder}>{shortAddress(bidder)}</span>
              {amount === null ? (
                <span className="sealed-bid">{revealOver ? "Never revealed" : "Sealed"}</span>
              ) : (
                <span className="revealed-bid">
                  {formatEth(amount)}
                  {sameAddress(bidder, highestBidder) && <strong> highest</strong>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
