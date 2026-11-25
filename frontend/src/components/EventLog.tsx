import { zeroAddress } from "viem";
import type { ContractEvent } from "../hooks/useAuctionData";
import { formatEth, shortAddress } from "../lib/format";

function describeEvent(event: ContractEvent): string {
  switch (event.eventName) {
    case "AuctionCreated":
      return `${shortAddress(event.args.seller)} created the auction`;
    case "BidCommitted":
      return `${shortAddress(event.args.bidder)} ${event.args.replaced ? "replaced a" : "placed a"} sealed bid`;
    case "BidRevealed":
      return `${shortAddress(event.args.bidder)} revealed ${formatEth(event.args.amount)}`;
    case "AuctionFinalized":
      return event.args.winner === zeroAddress
        ? "The auction ended with no winner"
        : `${shortAddress(event.args.winner)} won at ${formatEth(event.args.winningBid)}`;
    case "WinnerPaid":
      return `${shortAddress(event.args.winner)} paid ${formatEth(event.args.amountPaid)}`;
    case "WinnerDefaulted":
      return `${shortAddress(event.args.winner)} defaulted and lost ${formatEth(event.args.depositForfeited)}`;
    case "RefundWithdrawn":
      return `${shortAddress(event.args.bidder)} withdrew a ${formatEth(event.args.amount)} refund`;
    case "ForfeitClaimed":
      return `The seller claimed ${formatEth(event.args.amount)} from ${shortAddress(event.args.bidder)}`;
    default:
      return event.eventName;
  }
}

type Props = {
  events: readonly ContractEvent[];
  isLoading: boolean;
  isError: boolean;
};

export function EventLog({ events, isLoading, isError }: Props) {
  return (
    <section className="panel" aria-labelledby="events-title">
      <h2 id="events-title">Event log</h2>
      {isLoading && <p role="status">Loading the event history…</p>}
      {isError && (
        <p className="notice notice-error" role="alert">
          The event log could not be loaded.
        </p>
      )}
      <ol className="event-log">
        {events.map((event) => (
          <li key={`${event.transactionHash}-${event.logIndex}`}>
            <span>{describeEvent(event)}</span>
            <span className="event-block">Block {event.blockNumber.toString()}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
