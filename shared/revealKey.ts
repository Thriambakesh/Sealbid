import { getAddress, isAddress, isHex, size, type Address, type Hex } from "viem";
import { computeCommitment } from "./commitment.js";

// Everything a bidder needs to reveal a sealed bid later. BigInt values are
// stored as text because JSON cannot represent them.
export type RevealKey = {
  version: 1;
  chainId: string;
  contract: Address;
  auctionId: string;
  bidder: Address;
  bidAmountWei: string;
  salt: Hex;
  commitment: Hex;
};

type RevealKeyInput = {
  chainId: bigint;
  contract: Address;
  auctionId: bigint;
  bidder: Address;
  bidAmount: bigint;
  salt: Hex;
};

export function createRevealKey(input: RevealKeyInput): RevealKey {
  const contract = getAddress(input.contract);
  const bidder = getAddress(input.bidder);

  return {
    version: 1,
    chainId: input.chainId.toString(),
    contract,
    auctionId: input.auctionId.toString(),
    bidder,
    bidAmountWei: input.bidAmount.toString(),
    salt: input.salt,
    commitment: computeCommitment({
      chainId: input.chainId,
      contractAddress: contract,
      auctionId: input.auctionId,
      bidder,
      bidAmount: input.bidAmount,
      salt: input.salt,
    }),
  };
}

function isWholeNumber(value: unknown): value is string {
  return typeof value === "string" && /^\d+$/.test(value);
}

// Reads a reveal key file and rejects anything that is damaged or edited.
export function parseRevealKey(text: string): RevealKey {
  let value: Partial<RevealKey>;
  try {
    value = JSON.parse(text) as Partial<RevealKey>;
  } catch {
    throw new Error("This file is not a SealBid reveal key.");
  }

  const isValid =
    value !== null &&
    typeof value === "object" &&
    value.version === 1 &&
    isWholeNumber(value.chainId) &&
    isWholeNumber(value.auctionId) &&
    isWholeNumber(value.bidAmountWei) &&
    typeof value.contract === "string" &&
    isAddress(value.contract) &&
    typeof value.bidder === "string" &&
    isAddress(value.bidder) &&
    isHex(value.salt) &&
    size(value.salt) === 32 &&
    isHex(value.commitment) &&
    size(value.commitment) === 32;
  if (!isValid) throw new Error("This file is not a SealBid reveal key.");

  const key = createRevealKey({
    chainId: BigInt(value.chainId!),
    contract: value.contract!,
    auctionId: BigInt(value.auctionId!),
    bidder: value.bidder!,
    bidAmount: BigInt(value.bidAmountWei!),
    salt: value.salt!,
  });
  if (key.commitment !== value.commitment) {
    throw new Error("This reveal key has been changed or damaged.");
  }
  return key;
}
