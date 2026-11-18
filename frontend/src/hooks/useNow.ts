import { useEffect, useState } from "react";

const currentSeconds = () => BigInt(Math.floor(Date.now() / 1000));

// The current time in seconds, updated once per second.
export function useNow(): bigint {
  const [now, setNow] = useState(currentSeconds);

  useEffect(() => {
    const timer = setInterval(() => setNow(currentSeconds()), 1000);
    return () => clearInterval(timer);
  }, []);

  return now;
}
