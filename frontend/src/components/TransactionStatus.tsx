import type { TransactionState } from "../hooks/useTransaction";

export function TransactionStatus({ state }: { state: TransactionState }) {
  if (state.status === "idle") return null;

  if (state.status === "error") {
    return (
      <p className="notice notice-error" role="alert">
        <strong>{state.label} failed.</strong> {state.message}
      </p>
    );
  }

  const messages = {
    checking: "Checking that this will succeed…",
    wallet: "Confirm the transaction in MetaMask.",
    pending: "Waiting for the network to confirm it…",
    confirmed: "Confirmed.",
  };

  return (
    <p className={state.status === "confirmed" ? "notice notice-success" : "notice"} role="status">
      <strong>{state.label}:</strong> {messages[state.status]}
      {"hash" in state && <code className="hash"> {state.hash.slice(0, 18)}…</code>}
    </p>
  );
}
