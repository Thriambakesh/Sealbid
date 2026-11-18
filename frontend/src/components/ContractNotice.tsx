import type { ContractProblem } from "../lib/contract";

const messages: Record<Exclude<ContractProblem, null>, { title: string; detail: string }> = {
  "not-deployed": {
    title: "SealBid is not deployed on this network",
    detail: "For the local node, run npm run local:deploy, then restart the web app.",
  },
  unreachable: {
    title: "The network cannot be reached",
    detail: "For the local node, start it with npm run local:node.",
  },
  "missing-code": {
    title: "The contract is missing from this network",
    detail: "The local node was probably restarted. Run npm run local:deploy again.",
  },
};

export function ContractNotice({ problem }: { problem: Exclude<ContractProblem, null> }) {
  const message = messages[problem];
  return (
    <div className="empty-state" role="alert">
      <h1 tabIndex={-1}>{message.title}</h1>
      <p>{message.detail}</p>
    </div>
  );
}
