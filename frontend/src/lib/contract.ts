import type { Address, Hex } from "viem";
import { useBytecode, useChainId } from "wagmi";
import { sealBidAuctionHouseAbi } from "../../../shared/abi";

export const abi = sealBidAuctionHouseAbi;

export type Deployment = {
  network: string;
  chainId: number;
  address: Address;
  deploymentBlock: string;
  transactionHash: Hex;
};

// Finds whichever deployment files exist. A fresh clone has none.
const files = import.meta.glob<Deployment>("../../../contracts/deployments/*.json", {
  eager: true,
  import: "default",
});
const deployments = Object.values(files);

export function useDeployment() {
  const chainId = useChainId();
  return { chainId, deployment: deployments.find((item) => item.chainId === chainId) };
}

export type ContractProblem = "not-deployed" | "unreachable" | "missing-code" | null;

export function useContractProblem(): { problem: ContractProblem; isChecking: boolean } {
  const { chainId, deployment } = useDeployment();
  const bytecode = useBytecode({
    address: deployment?.address,
    chainId,
    query: { enabled: Boolean(deployment), refetchInterval: 5000, retry: 1 },
  });

  if (!deployment) return { problem: "not-deployed", isChecking: false };
  if (bytecode.isPending) return { problem: null, isChecking: true };
  if (bytecode.isError) return { problem: "unreachable", isChecking: false };
  return { problem: bytecode.data ? null : "missing-code", isChecking: false };
}
