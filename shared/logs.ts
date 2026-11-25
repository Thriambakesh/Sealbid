// Some RPC providers limit how many blocks one log request can cover. The
// free Alchemy plan allows only 10. This first tries the whole range, then
// falls back to small ranges, a few at a time, keeping the results in order.
export async function fetchInBlockRanges<T>(
  fromBlock: bigint,
  toBlock: bigint,
  fetchRange: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  maxSpan = 10n,
  parallel = 4,
): Promise<T[]> {
  if (fromBlock > toBlock) return [];

  try {
    return await fetchRange(fromBlock, toBlock);
  } catch (error) {
    if (toBlock - fromBlock + 1n <= maxSpan) throw error;
  }

  const ranges: [bigint, bigint][] = [];
  for (let start = fromBlock; start <= toBlock; start += maxSpan) {
    const end = start + maxSpan - 1n;
    ranges.push([start, end < toBlock ? end : toBlock]);
  }

  const results: T[][] = [];
  for (let index = 0; index < ranges.length; index += parallel) {
    const batch = ranges.slice(index, index + parallel);
    results.push(...(await Promise.all(batch.map(([start, end]) => fetchRange(start, end)))));
  }
  return results.flat();
}
