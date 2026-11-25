import { zeroAddress } from "viem";
import { useConnection } from "wagmi";
import { AuctionActions } from "../components/AuctionActions";
import { BidList } from "../components/BidList";
import { EventLog } from "../components/EventLog";
import { PageHeading } from "../components/PageHeading";
import { VerifyWinner } from "../components/VerifyWinner";
import { useAuction, useAuctionEvents } from "../hooks/useAuctionData";
import { useNow } from "../hooks/useNow";
import { formatDateTime, formatEth, formatTimeLeft, shortAddress } from "../lib/format";
import {
  AuctionPhase,
  nextDeadline,
  paymentDeadline,
  phaseAt,
  phaseLabels,
  type AuctionPhaseValue,
} from "../../../shared/phase";

const steps = ["Bidding", "Reveal", "Finalize", "Payment", "Closed"];

function currentStep(phase: AuctionPhaseValue): number {
  if (phase === AuctionPhase.Commit) return 0;
  if (phase === AuctionPhase.Reveal) return 1;
  if (phase === AuctionPhase.AwaitingFinalize) return 2;
  if (phase === AuctionPhase.AwaitingPayment || phase === AuctionPhase.PaymentOverdue) return 3;
  return 4;
}

export function AuctionPage({ auctionId }: { auctionId: bigint }) {
  const now = useNow();
  const { address } = useConnection();
  const { data: auction, isPending, isError } = useAuction(auctionId);
  const eventsQuery = useAuctionEvents(auctionId);
  const events = eventsQuery.data ?? [];

  if (isPending) return <p role="status">Loading auction…</p>;
  if (isError || !auction) {
    return (
      <div className="empty-state">
        <PageHeading title="Auction not found" />
        <p>This auction does not exist on the selected network.</p>
        <a href="#/">Back to auctions</a>
      </div>
    );
  }

  const phase = phaseAt(auction, now);
  const step = currentStep(phase);
  const deadline = nextDeadline(auction, phase);
  const minimum = auction.reservePrice > auction.deposit ? auction.reservePrice : auction.deposit;
  const revealStarted = now > auction.commitDeadline;
  const revealOver = now > auction.revealDeadline;
  const finalized = auction.finalizedAt > 0n;

  return (
    <article>
      <a className="back-link" href="#/">
        Back to auctions
      </a>
      <div className="auction-title">
        <PageHeading title={auction.description || `Auction ${auctionId}`} />
        <p className="auction-state">
          <strong>{phaseLabels[phase]}</strong>
          {deadline && <span> with {formatTimeLeft(deadline - now)} left</span>}
        </p>
      </div>

      <ol className="phase-track" aria-label="Auction progress">
        {steps.map((name, index) => (
          <li
            key={name}
            className={index < step ? "is-done" : index === step ? "is-current" : undefined}
            aria-current={index === step ? "step" : undefined}
          >
            {name}
          </li>
        ))}
      </ol>

      <div className="auction-layout">
        <div className="auction-main">
          {/* The key clears forms and messages when the wallet account changes. */}
          <AuctionActions
            key={address ?? "disconnected"}
            auctionId={auctionId}
            auction={auction}
            phase={phase}
            now={now}
            events={events}
          />
          <BidList events={events} highestBidder={auction.highestBidder} revealOver={revealOver} />
          <EventLog events={events} isLoading={eventsQuery.isPending} isError={eventsQuery.isError} />
        </div>

        <aside className="auction-side" aria-label="Auction details">
          <section className="panel" aria-labelledby="details-title">
            <h2 id="details-title">Details</h2>
            <dl className="facts">
              <div>
                <dt>Deposit</dt>
                <dd>{formatEth(auction.deposit)}</dd>
              </div>
              <div>
                <dt>Reserve price</dt>
                <dd>{formatEth(auction.reservePrice)}</dd>
              </div>
              <div>
                <dt>Minimum winning bid</dt>
                <dd>{formatEth(minimum)}</dd>
              </div>
              <div>
                <dt>{finalized ? "Winning bid" : "Highest revealed bid"}</dt>
                <dd>
                  {!revealStarted
                    ? "Sealed"
                    : auction.highestBidder === zeroAddress
                      ? "None"
                      : `${formatEth(auction.highestBid)} by ${shortAddress(auction.highestBidder)}`}
                </dd>
              </div>
              <div>
                <dt>Seller</dt>
                <dd title={auction.seller}>{shortAddress(auction.seller)}</dd>
              </div>
              <div>
                <dt>Bidding ends</dt>
                <dd>{formatDateTime(auction.commitDeadline)}</dd>
              </div>
              <div>
                <dt>Reveal ends</dt>
                <dd>{formatDateTime(auction.revealDeadline)}</dd>
              </div>
              {finalized && auction.highestBidder !== zeroAddress && (
                <div>
                  <dt>Payment due</dt>
                  <dd>{formatDateTime(paymentDeadline(auction))}</dd>
                </div>
              )}
            </dl>
          </section>
          {revealStarted && (
            <VerifyWinner auction={auction} events={events} eventsLoaded={eventsQuery.isSuccess} />
          )}
        </aside>
      </div>
    </article>
  );
}
