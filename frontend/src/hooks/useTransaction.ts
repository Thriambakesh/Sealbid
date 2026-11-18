import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { encodeFunctionData, type Abi, type Address, type Hex, type TransactionReceipt } from "viem";
import { useConnection, usePublicClient, useSendTransaction } from "wagmi";
import { abi, useDeployment } from "../lib/contract";
import { describeTransactionError } from "../lib/transactionError";

export type WriteCall =
  | { functionName: "createAuction"; args: readonly [bigint, bigint, bigint, bigint, bigint, string]; value?: undefined }
  | { functionName: "commitBid"; args: readonly [bigint, Hex]; value: bigint }
  | { functionName: "revealBid"; args: readonly [bigint, bigint, Hex]; value?: undefined }
  | { functionName: "finalize"; args: readonly [bigint]; value?: undefined }
  | { functionName: "payWinningBid"; args: readonly [bigint]; value: bigint }
  | { functionName: "declareDefault"; args: readonly [bigint]; value?: undefined }
  | { functionName: "withdrawRefund"; args: readonly [bigint]; value?: undefined }
  | { functionName: "claimForfeits"; args: readonly [bigint, readonly Address[]]; value?: undefined }
  | { functionName: "withdrawProceeds"; args: readonly []; value?: undefined };

export type TransactionState =
  | { status: "idle" }
  | { status: "checking"; label: string }
  | { status: "wallet"; label: string }
  | { status: "pending"; label: string; hash: Hex }
  | { status: "confirmed"; label: string; hash: Hex }
  | { status: "error"; label: string; message: string };

export function useTransaction() {
  const { address, chainId: walletChainId } = useConnection();
  const { chainId, deployment } = useDeployment();
  const publicClient = usePublicClient({ chainId });
  const { mutateAsync: sendTransaction } = useSendTransaction();
  const queryClient = useQueryClient();
  const [state, setState] = useState<TransactionState>({ status: "idle" });

  async function send(label: string, call: WriteCall): Promise<TransactionReceipt | null> {
    if (!address) {
      setState({ status: "error", label, message: "Connect your wallet first." });
      return null;
    }
    if (!deployment || !publicClient) {
      setState({ status: "error", label, message: "SealBid is not deployed on this network." });
      return null;
    }
    if (walletChainId !== chainId) {
      setState({ status: "error", label, message: "Switch your wallet to the selected network first." });
      return null;
    }

    try {
      const to = deployment.address;
      const data = encodeFunctionData({
        abi: abi as Abi,
        functionName: call.functionName,
        args: call.args as readonly unknown[],
      });

      // Trying the call first gives a clear error before the wallet opens.
      // "pending" uses the next block's time, which is what the transaction will see.
      setState({ status: "checking", label });
      await publicClient.call({ account: address, to, data, value: call.value, blockTag: "pending" });

      setState({ status: "wallet", label });
      const hash = await sendTransaction({ to, data, value: call.value, chainId });

      setState({ status: "pending", label, hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        setState({ status: "error", label, message: "The transaction was mined but reverted." });
        return null;
      }

      setState({ status: "confirmed", label, hash });
      await queryClient.invalidateQueries();
      return receipt;
    } catch (error) {
      setState({ status: "error", label, message: describeTransactionError(error) });
      return null;
    }
  }

  const isBusy = state.status === "checking" || state.status === "wallet" || state.status === "pending";
  return { state, send, isBusy };
}
