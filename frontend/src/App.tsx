import { ContractNotice } from "./components/ContractNotice";
import { Header } from "./components/Header";
import { PageHeading } from "./components/PageHeading";
import { useHashRoute } from "./hooks/useHashRoute";
import { useContractProblem } from "./lib/contract";
import { AuctionListPage } from "./pages/AuctionListPage";
import { AuctionPage } from "./pages/AuctionPage";
import { CreateAuctionPage } from "./pages/CreateAuctionPage";

export default function App() {
  const route = useHashRoute();
  const { problem, isChecking } = useContractProblem();

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault();
        document.getElementById("main-content")?.focus();
      }}>
        Skip to main content
      </a>
      <Header route={route} />
      <main id="main-content" tabIndex={-1}>
        {isChecking && <p role="status">Connecting to the network…</p>}
        {problem && <ContractNotice problem={problem} />}
        {!isChecking && !problem && (
          <>
            {route.page === "list" && <AuctionListPage />}
            {route.page === "create" && <CreateAuctionPage />}
            {route.page === "auction" && <AuctionPage key={route.auctionId.toString()} auctionId={route.auctionId} />}
            {route.page === "missing" && (
              <div className="empty-state">
                <PageHeading title="Page not found" />
                <a href="#/">Back to auctions</a>
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}
