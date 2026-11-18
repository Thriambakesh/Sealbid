import { useState, type ChangeEvent, type FormEvent } from "react";
import { toHex, zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { useConnection } from "wagmi";
import { AuctionPhase, AuctionStatus, type AuctionPhaseValue } from "../../../shared/phase";
import { createRevealKey, parseRevealKey, type RevealKey } from "../../../shared/revealKey";
import { useBidderStatus, useProceeds, type ContractEvent } from "../hooks/useAuctionData";
import { useTransaction } from "../hooks/useTransaction";
import { useDeployment } from "../lib/contract";
import { formatEth, parseEthAmount, sameAddress } from "../lib/format";
import { downloadRevealKey, loadRevealKey, saveRevealKey } from "../lib/revealStorage";
import { TransactionStatus } from "./TransactionStatus";

export type AuctionDetails = {
  seller: Address;
  commitDeadline: bigint;
  revealDeadline: bigint;
  paymentWindow: bigint;
  finalizedAt: bigint;
  status: number;
  highestBidder: Address;
  highestBid: bigint;
  deposit: bigint;
  reservePrice: bigint;
  description: string;
};

type Transaction = ReturnType<typeof useTransaction>;

type Props = {
  auctionId: bigint;
  auction: AuctionDetails;
  phase: AuctionPhaseValue;
  now: bigint;
  events: readonly ContractEvent[];
};

const MAX_FORFEIT_BATCH = 100;

function forfeitableBidders(events: readonly ContractEvent[]): Address[] {
  const committed = new Set<Address>();
  for (const event of events) {
    if (event.eventName === "BidCommitted") committed.add(event.args.bidder);
    if (event.eventName === "BidRevealed" || event.eventName === "ForfeitClaimed") {
      committed.delete(event.args.bidder);
    }
  }
  return [...committed].slice(0, MAX_FORFEIT_BATCH);
}

function CommitForm(props: {
  auctionId: bigint;
  auction: AuctionDetails;
  bidder: Address;
  hasCommitment: boolean;
  transaction: Transaction;
}) {
  const { auctionId, auction, bidder, hasCommitment, transaction } = props;
  const { chainId, deployment } = useDeployment();
  const [bid, setBid] = useState("");
  const [error, setError] = useState("");
  const bidWei = parseEthAmount(bid);
  const minimum = auction.reservePrice > auction.deposit ? auction.reservePrice : auction.deposit;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (bidWei === null || !deployment) {
      setError("Enter your bid in ETH, for example 1.5.");
      return;
    }
    setError("");

    const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const key = createRevealKey({
      chainId: BigInt(chainId),
      contract: deployment.address,
      auctionId,
      bidder,
      bidAmount: bidWei,
      salt,
    });

    // The key is saved first, so a closed tab cannot strand a confirmed bid.
    const saved = saveRevealKey(key);
    downloadRevealKey(key);
    if (!saved) setError("This browser could not store the key. Keep the downloaded file safe.");

    const receipt = await transaction.send(hasCommitment ? "Replace sealed bid" : "Commit sealed bid", {
      functionName: "commitBid",
      args: [auctionId, key.commitment],
      value: hasCommitment ? 0n : auction.deposit,
    });
    if (receipt) setBid("");
  }

  return (
    <form className="action" onSubmit={submit} noValidate>
      <h3>{hasCommitment ? "Replace your sealed bid" : "Place a sealed bid"}</h3>
      <label>
        Your bid (ETH)
        <input
          inputMode="decimal"
          value={bid}
          onChange={(event) => setBid(event.target.value)}
          aria-describedby="bid-help"
        />
      </label>
      <p id="bid-help" className="help">
        {hasCommitment
          ? "Your deposit is already locked, so replacing your bid sends no more ETH."
          : `You lock ${formatEth(auction.deposit)} now.`}{" "}
        A bid needs at least {formatEth(minimum)} to win.
      </p>
      {bidWei !== null && bidWei < minimum && (
        <p className="notice" role="status">
          This bid cannot win, but revealing it still returns your deposit.
        </p>
      )}
      <p className="notice notice-warning">
        A reveal key file will download. Keep it safe: if you lose it and this browser's data, you cannot reveal and
        you lose your deposit.
      </p>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={transaction.isBusy}>
        {hasCommitment ? "Replace sealed bid" : "Commit sealed bid"}
      </button>
    </form>
  );
}

function RevealForm(props: { auctionId: bigint; bidder: Address; commitment: Hex; transaction: Transaction }) {
  const { auctionId, bidder, commitment, transaction } = props;
  const { chainId, deployment } = useDeployment();
  const [uploaded, setUploaded] = useState<RevealKey | null>(null);
  const [fileError, setFileError] = useState("");
  const saved = deployment ? loadRevealKey(chainId, deployment.address, auctionId, bidder, commitment) : null;
  const key = uploaded ?? saved;

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploaded(null);
    setFileError("");

    try {
      const candidate = parseRevealKey(await file.text());
      const matches =
        candidate.commitment === commitment &&
        sameAddress(candidate.bidder, bidder) &&
        sameAddress(candidate.contract, deployment?.address) &&
        candidate.chainId === chainId.toString() &&
        candidate.auctionId === auctionId.toString();
      if (!matches) throw new Error("This reveal key does not belong to your current bid in this auction.");
      setUploaded(candidate);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "This file could not be read.");
    }
  }

  return (
    <div className="action">
      <h3>Reveal your bid</h3>
      {key ? (
        <>
          <p>
            Your sealed bid is <strong>{formatEth(BigInt(key.bidAmountWei))}</strong>.
          </p>
          <button
            type="button"
            disabled={transaction.isBusy}
            onClick={() =>
              transaction.send("Reveal bid", {
                functionName: "revealBid",
                args: [auctionId, BigInt(key.bidAmountWei), key.salt],
              })
            }
          >
            Reveal bid
          </button>
        </>
      ) : (
        <p>This browser does not have the key for your bid. Load the file you downloaded when you committed.</p>
      )}
      <label className="file-field">
        {key ? "Use a different reveal key file" : "Reveal key file"}
        <input type="file" accept="application/json,.json" onChange={readFile} />
      </label>
      {fileError && (
        <p className="notice notice-error" role="alert">
          {fileError}
        </p>
      )}
    </div>
  );
}

function SimpleAction(props: { title: string; detail: string; button: string; disabled: boolean; onClick: () => void }) {
  return (
    <div className="action">
      <h3>{props.title}</h3>
      <p>{props.detail}</p>
      <button type="button" disabled={props.disabled} onClick={props.onClick}>
        {props.button}
      </button>
    </div>
  );
}

export function AuctionActions({ auctionId, auction, phase, now, events }: Props) {
  const { address, isConnected } = useConnection();
  const transaction = useTransaction();
  const { data: bid } = useBidderStatus(auctionId, address);
  const { data: proceeds } = useProceeds(address);
  const send = transaction.send;
  const busy = transaction.isBusy;

  const finalized = auction.status !== AuctionStatus.Open;
  const revealOver = now > auction.revealDeadline;
  const isSeller = sameAddress(address, auction.seller);
  const isWinner = finalized && auction.highestBidder !== zeroAddress && sameAddress(address, auction.highestBidder);
  const hasCommitment = Boolean(bid && bid.commitment !== zeroHash);
  const hasRevealed = Boolean(bid?.revealed);
  const forfeits = isSeller && revealOver ? forfeitableBidders(events) : [];
  const amountDue = auction.highestBid - auction.deposit;

  const showCommit = phase === AuctionPhase.Commit && !isSeller;
  const showReveal = phase === AuctionPhase.Reveal && hasCommitment && !hasRevealed;
  const showFinalize = phase === AuctionPhase.AwaitingFinalize;
  const showPay = phase === AuctionPhase.AwaitingPayment && isWinner;
  const showDefault = phase === AuctionPhase.PaymentOverdue;
  const showRefund = finalized && hasRevealed && !isWinner && !bid?.refunded;
  const showForfeits = forfeits.length > 0;
  const showProceeds = isSeller && Boolean(proceeds);
  const hasAction =
    showCommit || showReveal || showFinalize || showPay || showDefault || showRefund || showForfeits || showProceeds;

  let note = "There is nothing for this account to do right now.";
  if (isSeller && phase === AuctionPhase.Commit) note = "You are the seller, so you cannot bid in this auction.";
  if (hasRevealed && !finalized) note = "Your bid is revealed. Wait for the auction to be finalized.";
  if (hasCommitment && !hasRevealed && revealOver) note = "You did not reveal in time, so your deposit is forfeited.";
  if (isWinner && phase === AuctionPhase.Paid) note = "You won this auction and your payment is complete.";
  if (bid?.refunded) note = "Your deposit has been refunded.";

  return (
    <section className="panel" aria-labelledby="actions-title">
      <h2 id="actions-title">Your actions</h2>
      {!isConnected && !showFinalize && !showDefault && <p>Connect MetaMask to take part in this auction.</p>}
      {!isConnected && (showFinalize || showDefault) && <p>Connect MetaMask to move this auction forward.</p>}

      {isConnected && !hasAction && <p>{note}</p>}

      {isConnected && address && (
        <div className="action-list">
          {showCommit && (
            <CommitForm
              auctionId={auctionId}
              auction={auction}
              bidder={address}
              hasCommitment={hasCommitment}
              transaction={transaction}
            />
          )}
          {showReveal && bid && (
            <RevealForm
              auctionId={auctionId}
              bidder={address}
              commitment={bid.commitment}
              transaction={transaction}
            />
          )}
          {showFinalize && (
            <SimpleAction
              title="Finalize the auction"
              detail="Bidding and reveals are over. Anyone can record the result."
              button="Finalize auction"
              disabled={busy}
              onClick={() => send("Finalize auction", { functionName: "finalize", args: [auctionId] })}
            />
          )}
          {showPay && (
            <SimpleAction
              title="You won"
              detail={`Your ${formatEth(auction.deposit)} deposit counts toward your ${formatEth(auction.highestBid)} bid.`}
              button={`Pay ${formatEth(amountDue)}`}
              disabled={busy}
              onClick={() =>
                send("Pay winning bid", { functionName: "payWinningBid", args: [auctionId], value: amountDue })
              }
            />
          )}
          {showDefault && (
            <SimpleAction
              title="Declare the winner in default"
              detail="The payment window has closed. The winner's deposit goes to the seller."
              button="Declare default"
              disabled={busy}
              onClick={() => send("Declare default", { functionName: "declareDefault", args: [auctionId] })}
            />
          )}
          {showRefund && (
            <SimpleAction
              title="Get your deposit back"
              detail={`You revealed a valid bid and can withdraw ${formatEth(auction.deposit)}.`}
              button="Withdraw refund"
              disabled={busy}
              onClick={() => send("Withdraw refund", { functionName: "withdrawRefund", args: [auctionId] })}
            />
          )}
          {showForfeits && (
            <SimpleAction
              title="Claim forfeited deposits"
              detail={`${forfeits.length} ${forfeits.length === 1 ? "bidder" : "bidders"} did not reveal.`}
              button={`Claim ${formatEth(BigInt(forfeits.length) * auction.deposit)}`}
              disabled={busy}
              onClick={() =>
                send("Claim forfeited deposits", { functionName: "claimForfeits", args: [auctionId, forfeits] })
              }
            />
          )}
          {showProceeds && (
            <SimpleAction
              title="Withdraw your proceeds"
              detail="This is your full balance across all your auctions."
              button={`Withdraw ${formatEth(proceeds ?? 0n)}`}
              disabled={busy}
              onClick={() => send("Withdraw proceeds", { functionName: "withdrawProceeds", args: [] })}
            />
          )}
        </div>
      )}

      <TransactionStatus state={transaction.state} />
    </section>
  );
}
