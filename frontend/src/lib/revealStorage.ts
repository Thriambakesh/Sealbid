import type { Address, Hex } from "viem";
import { parseRevealKey, type RevealKey } from "../../../shared/revealKey";

// Each key is stored under its commitment, so replacing a bid before the
// transaction confirms cannot destroy the key for the bid still on-chain.
function storageName(chainId: string, contract: Address, auctionId: string, bidder: Address, commitment: Hex) {
  return `sealbid:reveal:${chainId}:${contract}:${auctionId}:${bidder}:${commitment}`.toLowerCase();
}

export function saveRevealKey(key: RevealKey): boolean {
  try {
    const name = storageName(key.chainId, key.contract, key.auctionId, key.bidder, key.commitment);
    localStorage.setItem(name, JSON.stringify(key));
    return true;
  } catch {
    return false;
  }
}

export function loadRevealKey(
  chainId: number,
  contract: Address,
  auctionId: bigint,
  bidder: Address,
  commitment: Hex,
): RevealKey | null {
  try {
    const name = storageName(chainId.toString(), contract, auctionId.toString(), bidder, commitment);
    const saved = localStorage.getItem(name);
    return saved ? parseRevealKey(saved) : null;
  } catch {
    return null;
  }
}

export function downloadRevealKey(key: RevealKey) {
  const file = new Blob([JSON.stringify(key, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `sealbid-reveal-key-auction-${key.auctionId}-${key.commitment.slice(2, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
