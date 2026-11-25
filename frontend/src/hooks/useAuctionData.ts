import { useQuery } from "@tanstack/react-query";
import type { Address, GetContractEventsReturnType } from "viem";
import { usePublicClient, useReadContract, useReadContracts } from "wagmi";
import { fetchInBlockRanges } from "../../../shared/logs";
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

// Events already fetched for each contract, so a refresh only asks for new blocks.
const eventCache = new Map<string, { nextBlock: bigint; events: ContractEvent[] }>();

export function useAuctionEvents(auctionId: bigint) {
  const { chainId, deployment } = useDeployment();
  const publicClient = usePublicClient({ chainId });

  return useQuery({
    queryKey: ["auction-events", chainId, deployment?.address, auctionId.toString()],
    enabled: Boolean(deployment && publicClient),
    refetchInterval: REFRESH_MS,
    queryFn: async (): Promise<ContractEvent[]> => {
      const address = deployment!.address;
      const cacheKey = `${chainId}:${address}`;
      const cached = eventCache.get(cacheKey) ?? { nextBlock: BigInt(deployment!.deploymentBlock), events: [] };
      const latest = await publicClient!.getBlockNumber();

      const fresh = await fetchInBlockRanges(cached.nextBlock, latest, (fromBlock, toBlock) =>
        publicClient!.getContractEvents({ address, abi, fromBlock, toBlock, strict: true }),
      );

      // Two refreshes can overlap, so drop any event already stored.
      const seen = new Set(cached.events.map((event) => `${event.transactionHash}-${event.logIndex}`));
      const events = [...cached.events, ...fresh.filter((event) => !seen.has(`${event.transactionHash}-${event.logIndex}`))];
      eventCache.set(cacheKey, { nextBlock: latest + 1n, events });

      return events.filter((event) => "auctionId" in event.args && event.args.auctionId === auctionId);
    },
  });
}
