import { useQuery } from "@tanstack/react-query";
import type { Address, GetContractEventsReturnType } from "viem";
import { usePublicClient, useReadContract, useReadContracts } from "wagmi";
import type { AuctionDetails } from "../components/AuctionActions";
import { abi, useDeployment } from "../lib/contract";

const REFRESH_MS = 3000;

export type ContractEvent = GetContractEventsReturnType<typeof abi, undefined, true>[number];

export function useAuctionList() {
  const { chainId, deployment } = useDeployment();
  const count = useReadContract({
    address: deployment?.address,
    abi,
    functionName: "auctionCount",
    chainId,
    query: { enabled: Boolean(deployment), refetchInterval: REFRESH_MS },
  });

  // Newest auctions first.
  const ids = Array.from({ length: Number(count.data ?? 0n) }, (_, index) => (count.data ?? 0n) - BigInt(index));
  const auctions = useReadContracts({
    contracts: ids.map((id) => ({
      address: deployment?.address,
      abi,
      functionName: "getAuction" as const,
      args: [id] as const,
      chainId,
    })),
    allowFailure: false,
    query: { enabled: Boolean(deployment) && ids.length > 0, refetchInterval: REFRESH_MS },
  });

  return {
    auctions: ((auctions.data ?? []) as readonly AuctionDetails[]).map((auction, index) => ({
      id: ids[index],
      auction,
    })),
    isLoading: count.isPending || (ids.length > 0 && auctions.isPending),
    isError: count.isError || auctions.isError,
  };
}

export function useAuction(auctionId: bigint) {
  const { chainId, deployment } = useDeployment();
  return useReadContract({
    address: deployment?.address,
    abi,
    functionName: "getAuction",
    args: [auctionId],
    chainId,
    query: { enabled: Boolean(deployment), refetchInterval: REFRESH_MS, retry: 1 },
  });
}

export function useBidderStatus(auctionId: bigint, bidder?: Address) {
  const { chainId, deployment } = useDeployment();
  return useReadContract({
    address: deployment?.address,
    abi,
    functionName: "getBidderStatus",
    args: bidder ? [auctionId, bidder] : undefined,
    chainId,
    query: { enabled: Boolean(deployment && bidder), refetchInterval: REFRESH_MS },
  });
}

export function useProceeds(seller?: Address) {
  const { chainId, deployment } = useDeployment();
  return useReadContract({
    address: deployment?.address,
    abi,
    functionName: "proceeds",
    args: seller ? [seller] : undefined,
    chainId,
    query: { enabled: Boolean(deployment && seller), refetchInterval: REFRESH_MS },
  });
}

export function useAuctionEvents(auctionId: bigint) {
  const { chainId, deployment } = useDeployment();
  const publicClient = usePublicClient({ chainId });

  return useQuery({
    queryKey: ["auction-events", chainId, deployment?.address, auctionId.toString()],
    enabled: Boolean(deployment && publicClient),
    refetchInterval: REFRESH_MS,
    queryFn: async (): Promise<ContractEvent[]> => {
      const events = await publicClient!.getContractEvents({
        address: deployment!.address,
        abi,
        fromBlock: BigInt(deployment!.deploymentBlock),
        toBlock: "latest",
        strict: true,
      });
      return events.filter((event) => "auctionId" in event.args && event.args.auctionId === auctionId);
    },
  });
}
