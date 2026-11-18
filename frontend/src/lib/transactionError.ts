import { decodeErrorResult, isHex, type Hex } from "viem";
import { contractErrorMessages } from "../../../shared/errors";
import { abi } from "./contract";

type ErrorLike = {
  name?: string;
  code?: number;
  data?: unknown;
  cause?: unknown;
  message?: string;
  shortMessage?: string;
};

function errorChain(error: unknown): ErrorLike[] {
  const chain: ErrorLike[] = [];
  let current = error as ErrorLike | undefined;
  while (current && typeof current === "object" && chain.length < 12) {
    chain.push(current);
    current = current.cause as ErrorLike | undefined;
  }
  return chain;
}

function findRevertData(chain: ErrorLike[]): Hex | undefined {
  for (const item of chain) {
    const nested = (item.data as { data?: unknown } | undefined)?.data;
    for (const candidate of [item.data, nested]) {
      if (isHex(candidate) && candidate.length >= 10) return candidate;
    }
  }
  return undefined;
}

export function describeTransactionError(error: unknown): string {
  const chain = errorChain(error);

  if (chain.some((item) => item.code === 4001 || item.name === "UserRejectedRequestError")) {
    return "You cancelled this request in your wallet.";
  }

  const revertData = findRevertData(chain);
  if (revertData) {
    try {
      const { errorName } = decodeErrorResult({ abi, data: revertData });
      return contractErrorMessages[errorName] ?? `The contract rejected this: ${errorName}.`;
    } catch {
      return "The contract rejected this transaction.";
    }
  }

  const text = chain.map((item) => item.message ?? "").join(" ").toLowerCase();
  if (text.includes("insufficient funds")) return "This account does not have enough ETH.";
  if (text.includes("failed to fetch") || text.includes("http request failed")) {
    return "The network could not be reached. Check that it is running and try again.";
  }

  return chain[0]?.shortMessage ?? "The transaction could not be completed.";
}
