import { metadataFor, symbolSlots } from "../metadata/lookup";
import { replaceEqualDeep } from "@tanstack/react-query";
import {
  type SymbolMetadataCache,
  writeSymbolMetadataCache,
  readSymbolMetadataCache,
  compareVersion,
} from "../symbol-metadata";
import type { MarketSymbol, InstrumentState } from "../types";
import type { QueryClient } from "@tanstack/react-query";
import { canonicalSymbol, lastTradingEventTimestamps, noteTradingEventTime } from "./state";
import { applySymbolToQueryCaches } from "./instruments";

function upsertCachedSymbol(cache: SymbolMetadataCache, symbol: MarketSymbol): void {
  const index = symbolSlots(cache.symbols).get(symbol.symbol);
  if (index !== undefined && replaceEqualDeep(cache.symbols[index], symbol) === cache.symbols[index]) return;
  const symbols = cache.symbols.slice();
  symbols[index ?? symbols.length] = symbol;
  writeSymbolMetadataCache({
    ...cache,
    symbols,
    // A single-symbol response doesn't advance the full-list watermark, so
    // it must not postpone incremental synchronization for other symbols.
  });
}

function finiteTime(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value);
}

export function applySymbolTradingState(
  queryClient: QueryClient,
  rawSymbol: string,
  state: InstrumentState,
  reason?: string | null,
  haltedAt?: string | null,
  haltedUntil?: string | null,
  updatedAt?: string | null,
  eventTime?: number,
  version?: string | number,
): boolean {
  const symbol = canonicalSymbol(rawSymbol);
  if (!symbol) return false;

  const parsedEventTime = finiteTime(eventTime)
    ? eventTime
    : updatedAt
      ? Date.parse(updatedAt)
      : haltedAt
        ? Date.parse(haltedAt)
        : undefined;

  const lastSeen = lastTradingEventTimestamps.get(symbol);
  if (lastSeen !== undefined && (!finiteTime(parsedEventTime) || parsedEventTime <= lastSeen)) return false;

  const cache = readSymbolMetadataCache();
  const existing = metadataFor(cache, symbol);
  if (!cache || !existing) {
    if (finiteTime(parsedEventTime)) noteTradingEventTime(symbol, parsedEventTime);
    return false;
  }

  if (version !== undefined && version !== null && compareVersion(String(version), existing.version) < 0) {
    return false;
  }
  const existingTime = Date.parse(existing.updated_at || existing.halted_at || "");
  if (Number.isFinite(existingTime) && (!finiteTime(parsedEventTime) || parsedEventTime < existingTime)) {
    return false;
  }

  if (finiteTime(parsedEventTime)) noteTradingEventTime(symbol, parsedEventTime);
  const effectiveUpdatedAt = updatedAt ||
    (finiteTime(parsedEventTime) ? new Date(parsedEventTime).toISOString() : existing.updated_at || new Date().toISOString());
  const trading = state === "TRADING";
  const updatedSymbol: MarketSymbol = {
    ...existing,
    state,
    halt_reason: trading ? null : reason !== undefined ? reason : existing.halt_reason,
    halted_at: trading
      ? null
      : haltedAt !== undefined ? haltedAt : state === "HALTED" ? effectiveUpdatedAt : existing.halted_at,
    halted_until: trading ? null : haltedUntil !== undefined ? haltedUntil : existing.halted_until,
    updated_at: effectiveUpdatedAt,
    version: version !== undefined && version !== null ? String(version) : existing.version,
  };
  upsertCachedSymbol(cache, updatedSymbol);
  applySymbolToQueryCaches(queryClient, updatedSymbol);
  return true;
}

/** Applies an authoritative symbol response to persistent and mounted caches. */
export function cacheSymbolMetadata(queryClient: QueryClient, fresh: MarketSymbol): void {
  const current = readSymbolMetadataCache();
  const existing = metadataFor(current, fresh.symbol);
  if (existing) {
    // An unversioned notice can be newer than its underlying state change.
    // Keep its state against a lagging batch, but let a matching server row
    // restore the actual halt time and reason. The event watermark stays high.
    const order = compareVersion(fresh.version, existing.version);
    if (order < 0) return;
    const before = Date.parse(existing.updated_at);
    const after = Date.parse(fresh.updated_at);
    if (order === 0 && finiteTime(before) &&
      (!finiteTime(after) || (after < before && fresh.state !== existing.state))) return;
  }

  noteTradingEventTime(fresh.symbol, Date.parse(fresh.updated_at || "0"));
  if (current) upsertCachedSymbol(current, fresh);
  applySymbolToQueryCaches(queryClient, fresh);
}
