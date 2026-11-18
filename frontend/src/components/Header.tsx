import { hardhat, sepolia } from "wagmi/chains";
import {
  useChainId,
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import type { Route } from "../hooks/useHashRoute";
import { shortAddress } from "../lib/format";
import { describeTransactionError } from "../lib/transactionError";

const networks = [
  { id: hardhat.id, name: "Local node" },
  { id: sepolia.id, name: "Sepolia" },
];

export function Header({ route }: { route: Route }) {
  const chainId = useChainId();
  const { address, chainId: walletChainId, isConnected } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const selectedNetwork = networks.find((network) => network.id === chainId);
  const wrongNetwork = isConnected && walletChainId !== chainId;

  function connectWallet() {
    if (connectors[0]) connect.mutate({ connector: connectors[0] });
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <a className="brand" href="#/">
          <span className="brand-seal" aria-hidden="true" />
          SealBid
        </a>

        <nav aria-label="Main">
          <a href="#/" aria-current={route.page === "list" ? "page" : undefined}>
            Auctions
          </a>
          <a href="#/create" aria-current={route.page === "create" ? "page" : undefined}>
            Create auction
          </a>
        </nav>

        <div className="wallet">
          <label>
            Network
            <select
              value={chainId}
              onChange={(event) => {
                switchChain.mutate({ chainId: Number(event.target.value) as typeof hardhat.id });
              }}
            >
              {networks.map((network) => (
                <option key={network.id} value={network.id}>
                  {network.name}
                </option>
              ))}
            </select>
          </label>

          {isConnected && address ? (
            <>
              <span className="wallet-address" title={address}>
                {shortAddress(address)}
              </span>
              <button type="button" className="button-quiet" onClick={() => disconnect.mutate({})}>
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" onClick={connectWallet} disabled={connect.isPending}>
              {connect.isPending ? "Connecting…" : "Connect MetaMask"}
            </button>
          )}
        </div>
      </div>

      {wrongNetwork && (
        <p className="header-message" role="status">
          MetaMask is on a different network.{" "}
          <button
            type="button"
            className="button-link"
            onClick={() => switchChain.mutate({ chainId: chainId as typeof hardhat.id })}
          >
            Switch to {selectedNetwork?.name}
          </button>
        </p>
      )}
      {connect.error && (
        <p className="header-message header-error" role="alert">
          {(connect.error as Error).name === "ProviderNotFoundError"
            ? "MetaMask was not found. Install it in this browser, then reload the page."
            : describeTransactionError(connect.error)}
        </p>
      )}
      {switchChain.error && (
        <p className="header-message header-error" role="alert">
          {describeTransactionError(switchChain.error)}
        </p>
      )}
    </header>
  );
}
