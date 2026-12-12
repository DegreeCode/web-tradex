import type { MarketSymbol } from "../types";
import { apiData, buildQuery } from "../api";
import { isMarketSymbol, readSymbolMetadataCache, ensureSymbolMetadataCache } from "../symbol-metadata";
import type { QueryClient } from "@tanstack/react-query";
import { canonicalSymbol } from "./state";
import { cacheSymbolMetadata } from "./symbol-state";

async function fetchSymbol(symbol: string): Promise<MarketSymbol | null> {
  const batch = await apiData<MarketSymbol[]>(`/api/v1/market/symbols/batch${buildQuery({ symbols: symbol })}`);
  const fresh = Array.isArray(batch) ? batch.find((row) => row?.symbol === symbol) : undefined;
  return isMarketSymbol(fresh) ? fresh : null;
}

const symbolMetadataRefreshes = new Map<string, Promise<void>>();

/** Shares one in-flight batch request per symbol across WS and notification paths. */
export function refreshSymbolMetadata(queryClient: QueryClient, rawSymbol: string): Promise<void> {
  const symbol = canonicalSymbol(rawSymbol);
  if (!symbol) return Promise.resolve();
  const inFlight = symbolMetadataRefreshes.get(symbol);
  if (inFlight) return inFlight;
  const refresh = fetchSymbol(symbol)
    .then((fresh) => {
      if (fresh) cacheSymbolMetadata(queryClient, fresh);
    })
    .catch(() => undefined) // Non-blocking background recovery.
    .finally(() => symbolMetadataRefreshes.delete(symbol));
  symbolMetadataRefreshes.set(symbol, refresh);
  return refresh;
}

/** Establish a base row before reconciling notifications for a newly listed symbol. */
export async function refreshMissingSymbolMetadata(queryClient: QueryClient, symbol: string): Promise<void> {
  if (!readSymbolMetadataCache()) await ensureSymbolMetadataCache().catch(() => undefined);
  await refreshSymbolMetadata(queryClient, symbol);
}
