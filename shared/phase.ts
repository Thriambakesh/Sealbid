// These numbers follow the order of the enums in the contract.
export const AuctionStatus = { Open: 0, NoWinner: 1, AwaitingPayment: 2, Paid: 3, Defaulted: 4 } as const;

export const AuctionPhase = {
  Commit: 0,
  Reveal: 1,
  AwaitingFinalize: 2,
  AwaitingPayment: 3,
  PaymentOverdue: 4,
  Paid: 5,
  Defaulted: 6,
  NoWinner: 7,
} as const;

export type AuctionPhaseValue = (typeof AuctionPhase)[keyof typeof AuctionPhase];

export type AuctionTiming = {
  commitDeadline: bigint;
  revealDeadline: bigint;
  paymentWindow: bigint;
  finalizedAt: bigint;
  status: number;
};

export const phaseLabels: Record<AuctionPhaseValue, string> = {
  [AuctionPhase.Commit]: "Bidding open",
  [AuctionPhase.Reveal]: "Reveal open",
  [AuctionPhase.AwaitingFinalize]: "Ready to finalize",
  [AuctionPhase.AwaitingPayment]: "Waiting for payment",
  [AuctionPhase.PaymentOverdue]: "Payment overdue",
  [AuctionPhase.Paid]: "Paid",
  [AuctionPhase.Defaulted]: "Winner defaulted",
  [AuctionPhase.NoWinner]: "No winner",
};

export function paymentDeadline(auction: AuctionTiming): bigint {
  return auction.finalizedAt + auction.paymentWindow;
}

// Follows getPhase in the contract, but uses the time given by the caller. The
// browser can then update a phase the moment a deadline passes.
export function phaseAt(auction: AuctionTiming, now: bigint): AuctionPhaseValue {
  if (auction.status === AuctionStatus.Open) {
    if (now <= auction.commitDeadline) return AuctionPhase.Commit;
    if (now <= auction.revealDeadline) return AuctionPhase.Reveal;
    return AuctionPhase.AwaitingFinalize;
  }
  if (auction.status === AuctionStatus.NoWinner) return AuctionPhase.NoWinner;
  if (auction.status === AuctionStatus.Paid) return AuctionPhase.Paid;
  if (auction.status === AuctionStatus.Defaulted) return AuctionPhase.Defaulted;
  return now <= paymentDeadline(auction) ? AuctionPhase.AwaitingPayment : AuctionPhase.PaymentOverdue;
}

// The deadline the current phase is counting down to, if it has one.
export function nextDeadline(auction: AuctionTiming, phase: AuctionPhaseValue): bigint | null {
  if (phase === AuctionPhase.Commit) return auction.commitDeadline;
  if (phase === AuctionPhase.Reveal) return auction.revealDeadline;
  if (phase === AuctionPhase.AwaitingPayment) return paymentDeadline(auction);
  return null;
}
