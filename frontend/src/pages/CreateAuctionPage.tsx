import { useState, type FormEvent } from "react";
import { parseEventLogs } from "viem";
import { useConnection } from "wagmi";
import { PageHeading } from "../components/PageHeading";
import { TransactionStatus } from "../components/TransactionStatus";
import { useTransaction } from "../hooks/useTransaction";
import { abi } from "../lib/contract";
import { parseEthAmount } from "../lib/format";

function minutesToSeconds(text: string): bigint | null {
  const minutes = Number(text);
  return Number.isFinite(minutes) && minutes > 0 ? BigInt(Math.round(minutes * 60)) : null;
}

export function CreateAuctionPage() {
  const { isConnected } = useConnection();
  const transaction = useTransaction();
  const [description, setDescription] = useState("");
  const [deposit, setDeposit] = useState("0.1");
  const [reserve, setReserve] = useState("0");
  const [commitMinutes, setCommitMinutes] = useState("5");
  const [revealMinutes, setRevealMinutes] = useState("5");
  const [paymentMinutes, setPaymentMinutes] = useState("10");
  const [formError, setFormError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const depositWei = parseEthAmount(deposit);
    const reserveWei = parseEthAmount(reserve);
    const commitSeconds = minutesToSeconds(commitMinutes);
    const revealSeconds = minutesToSeconds(revealMinutes);
    const paymentSeconds = minutesToSeconds(paymentMinutes);

    if (new TextEncoder().encode(description).length > 256) {
      setFormError("Keep the description to 256 bytes or fewer.");
    } else if (!description.trim()) {
      setFormError("Describe the item being sold.");
    } else if (!depositWei) {
      setFormError("Enter a deposit greater than 0 ETH.");
    } else if (reserveWei === null) {
      setFormError("Enter a reserve price of 0 ETH or more.");
    } else if (!commitSeconds || !revealSeconds || !paymentSeconds) {
      setFormError("Enter a duration greater than 0 for each period.");
    } else {
      setFormError("");
      const commitDeadline = BigInt(Math.floor(Date.now() / 1000)) + commitSeconds;
      const receipt = await transaction.send("Create auction", {
        functionName: "createAuction",
        args: [
          commitDeadline,
          commitDeadline + revealSeconds,
          depositWei,
          reserveWei,
          paymentSeconds,
          description.trim(),
        ],
      });

      if (receipt) {
        const [created] = parseEventLogs({ abi, logs: receipt.logs, eventName: "AuctionCreated" });
        window.location.hash = `#/auction/${created.args.auctionId}`;
      }
    }
  }

  return (
    <div className="narrow">
      <PageHeading title="Create auction" />
      <p className="lead">Every bidder locks the same deposit. Bids stay sealed until the reveal period.</p>

      <form onSubmit={submit} noValidate>
        <label>
          Item description
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            required
            aria-required="true"
          />
        </label>

        <div className="field-row">
          <label>
            Deposit (ETH)
            <input inputMode="decimal" value={deposit} onChange={(event) => setDeposit(event.target.value)} />
          </label>
          <label>
            Reserve price (ETH)
            <input inputMode="decimal" value={reserve} onChange={(event) => setReserve(event.target.value)} />
          </label>
        </div>

        <fieldset>
          <legend>How long each period lasts, in minutes</legend>
          <div className="field-row field-row-three">
            <label>
              Bidding
              <input
                inputMode="decimal"
                value={commitMinutes}
                onChange={(event) => setCommitMinutes(event.target.value)}
              />
            </label>
            <label>
              Reveal
              <input
                inputMode="decimal"
                value={revealMinutes}
                onChange={(event) => setRevealMinutes(event.target.value)}
              />
            </label>
            <label>
              Winner's payment
              <input
                inputMode="decimal"
                value={paymentMinutes}
                onChange={(event) => setPaymentMinutes(event.target.value)}
              />
            </label>
          </div>
        </fieldset>

        {formError && (
          <p className="notice notice-error" role="alert">
            {formError}
          </p>
        )}
        {!isConnected && <p className="notice">Connect MetaMask to create an auction.</p>}
        <button type="submit" disabled={!isConnected || transaction.isBusy}>
          Create auction
        </button>
      </form>

      <TransactionStatus state={transaction.state} />
    </div>
  );
}
