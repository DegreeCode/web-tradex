import type { Instrument } from "@/lib/types";

function buildIndex(instruments: Instrument[]) {
  const positions = new Map<string, number>();
  let tradingCount = 0;
  const rows = instruments.map(({ symbol, name, tags, state }, index) => {
    positions.set(symbol, index);
    if (state === "TRADING") tradingCount++;
    return { symbol, name, tags, state, terms: [symbol, name, ...tags].map(term => term.toLowerCase()) };
  });
  return { rows, positions, tradingCount };
}

// Quotes replace instrument objects on each tick. The search index only
// depends on listing order and the fields used by the count or search.
export function createMarketIndex() {
  let index = buildIndex([]);
  return (instruments: Instrument[]) => {
    if (instruments.length !== index.rows.length || instruments.some((row, i) => {
      const old = index.rows[i];
      return row.symbol !== old.symbol || row.name !== old.name || row.tags !== old.tags || row.state !== old.state;
    })) index = buildIndex(instruments);
    return index;
  };
}
