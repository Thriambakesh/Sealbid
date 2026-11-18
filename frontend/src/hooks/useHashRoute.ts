import { useEffect, useState } from "react";

export type Route =
  | { page: "list" }
  | { page: "create" }
  | { page: "auction"; auctionId: bigint }
  | { page: "missing" };

function readRoute(): Route {
  const path = window.location.hash.replace(/^#/, "") || "/";
  if (path === "/") return { page: "list" };
  if (path === "/create") return { page: "create" };

  const match = /^\/auction\/(\d+)$/.exec(path);
  return match ? { page: "auction", auctionId: BigInt(match[1]) } : { page: "missing" };
}

// Three pages do not need a router library. The address after # picks the page.
export function useHashRoute(): Route {
  const [route, setRoute] = useState(readRoute);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);

  return route;
}
