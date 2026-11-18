import { encodeAbiParameters, sha256, type Address, type Hex } from "viem";

export type CommitmentInput = {
  chainId: bigint;
  contractAddress: Address;
  auctionId: bigint;
  bidder: Address;
  bidAmount: bigint;
  salt: Hex;
};

// Must match computeCommitment in SealBidAuctionHouse.sol:
// sha256(abi.encode(chainId, contract, auctionId, bidder, bidAmount, salt))
export function computeCommitment(input: CommitmentInput): Hex {
  const encoded = encodeAbiParameters(
    [
      { type: "uint256" },
      { type: "address" },
      { type: "uint256" },
      { type: "address" },
      { type: "uint256" },
      { type: "bytes32" },
    ],
    [
      input.chainId,
      input.contractAddress,
      input.auctionId,
      input.bidder,
      input.bidAmount,
      input.salt,
    ],
  );

  return sha256(encoded);
}
