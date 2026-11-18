import { PageHeading } from "../components/PageHeading";
import { useAuctionList } from "../hooks/useAuctionData";
import { useNow } from "../hooks/useNow";
import { formatEth, formatTimeLeft } from "../lib/format";
import { nextDeadline, phaseAt, phaseLabels } from "../../../shared/phase";

export function AuctionListPage() {
  const now = useNow();
  const { auctions, isLoading, isError } = useAuctionList();

  return (
    <>
      <div className="page-title">
        <PageHeading title="Auctions" />
        <a className="button-link-solid" href="#/create">
          Create auction
        </a>
      </div>

      {isLoading && <p role="status">Loading auctions…</p>}
      {isError && (
        <p className="notice notice-error" role="alert">
          Auctions could not be loaded. Check that the network is running.
        </p>
      )}
      {!isLoading && !isError && auctions.length === 0 && (
        <div className="empty-state">
          <h2>No auctions yet</h2>
          <p>Create the first auction on this network.</p>
        </div>
      )}

      {auctions.length > 0 && (
        <ul className="auction-list">
          {auctions.map(({ id, auction }) => {
            const phase = phaseAt(auction, now);
            const deadline = nextDeadline(auction, phase);
            return (
              <li key={id.toString()}>
                <a className="auction-name" href={`#/auction/${id}`}>
                  {auction.description || `Auction ${id}`}
                </a>
                <span className="auction-phase">{phaseLabels[phase]}</span>
                <span>{deadline ? `${formatTimeLeft(deadline - now)} left` : "No deadline running"}</span>
                <span>Reserve {formatEth(auction.reservePrice)}</span>
                <span>Deposit {formatEth(auction.deposit)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
