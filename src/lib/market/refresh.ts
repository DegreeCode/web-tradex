import type { MarketSymbol, InstrumentState } from "../types";
import { apiData, buildQuery } from "../api";
import { isMarketSymbol, readSymbolMetadataCache, ensureSymbolMetadataCache } from "../symbol-metadata";
import type { QueryClient } from "@tanstack/react-query";
import { canonicalSymbol, noteTradingEventTime } from "./state";
import { cacheSymbolMetadata, upsertCachedSymbol } from "./symbol-state";
import { applySymbolToQueryCaches } from "./instruments";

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

/**
 * Loads a symbol the local cache does not know yet. A trading notification
 * newer than the fetched row wins, since the batch can lag behind the event.
 */
export async function refreshMissingSymbolMetadata(
  queryClient: QueryClient,
  rawSymbol: string,
  targetState?: InstrumentState,
  haltReason?: string | null,
  haltedAt?: string | null,
  createdAt?: string,
): Promise<void> {
  const symbol = canonicalSymbol(rawSymbol);
  if (!symbol) return;
  try {
    const fetched = await fetchSymbol(symbol);
    if (!fetched) return;

    let finalSymbol = fetched;
    const fetchedTime = Date.parse(fetched.updated_at || "0");
    let watermark = fetchedTime;
    if (targetState && createdAt) {
      const notifiedTime = Date.parse(createdAt);
      if (Number.isFinite(notifiedTime) && (!Number.isFinite(fetchedTime) || fetchedTime <= notifiedTime)) {
        finalSymbol = {
          ...fetched,
          state: targetState,
          halt_reason: haltReason ?? fetched.halt_reason,
          halted_at: haltedAt ?? fetched.halted_at,
          updated_at: createdAt,
        };
        watermark = notifiedTime;
      }
    }
    noteTradingEventTime(finalSymbol.symbol, watermark);

    const current = readSymbolMetadataCache() ?? (await ensureSymbolMetadataCache().catch(() => null));
    if (current) upsertCachedSymbol(current, finalSymbol);
    applySymbolToQueryCaches(queryClient, finalSymbol);
  } catch {
    // Non-blocking background recovery.
  }
}
