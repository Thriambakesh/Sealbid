import { formatEther, parseEther, type Address } from "viem";

export function formatEth(wei: bigint): string {
  return `${formatEther(wei)} ETH`;
}

export function shortAddress(address: Address): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function sameAddress(first?: Address, second?: Address): boolean {
  return Boolean(first && second && first.toLowerCase() === second.toLowerCase());
}

export function formatTimeLeft(seconds: bigint): string {
  const total = Number(seconds > 0n ? seconds : 0n);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remaining = total % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${remaining}s`;
  return `${remaining}s`;
}

export function formatDateTime(timestamp: bigint): string {
  return new Date(Number(timestamp) * 1000).toLocaleString();
}

// Returns null unless the text is a plain, non-negative ETH amount.
export function parseEthAmount(text: string): bigint | null {
  const value = text.trim();
  if (!/^(\d+(\.\d{1,18})?|\.\d{1,18})$/.test(value)) return null;
  return parseEther(value);
}
