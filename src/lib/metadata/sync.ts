import { replaceEqualDeep } from "@tanstack/react-query";
import {
  type SymbolMetadataCache,
  MARKET_PAGE_SIZE,
  type SymbolChanges,
  isSymbolChanges,
  isMarketSymbol,
  SYMBOL_METADATA_SCHEMA_VERSION,
  SYMBOL_BOOTSTRAP_LOCK_MS,
  type SymbolChange,
  SYMBOL_BATCH_LIMIT,
  compareVersion,
} from "./contracts";
import { buildQuery, apiPage, apiData } from "../api";
import type { Page, MarketSymbol } from "../types";
import { writeSymbolMetadataCache, readSymbolMetadataCache } from "./storage";
import {
  tryAcquireSymbolBootstrapLock,
  releaseSymbolBootstrapLock,
  waitForSymbolMetadataCache,
} from "./bootstrap-lock";

let symbolMetadataBootstrapPromise: Promise<SymbolMetadataCache> | null = null;

let symbolMetadataInitialValidationDone = false;

let symbolMetadataSyncPromise: Promise<SymbolMetadataCache> | null = null;

export async function fetchAllPages<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const collected: T[] = [];
  let cursor: string | null = null;
  const seenCursors = new Set<string>();
  while (true) {
    const paginationQuery = buildQuery({ limit: MARKET_PAGE_SIZE, cursor });
    const page: Page<T> = await apiPage<T>(
      `${path}${paginationQuery ? (path.includes("?") ? `&${paginationQuery.slice(1)}` : paginationQuery) : ""}`,
      { signal },
    );
    collected.push(...page.data);
    if (!page.page.has_more || !page.page.next_cursor) break;
    if (seenCursors.has(page.page.next_cursor)) {
      throw new Error("Repeated market pagination cursor");
    }
    seenCursors.add(page.page.next_cursor);
    cursor = page.page.next_cursor;
  }
  return collected;
}

async function bootstrapSymbolMetadata(): Promise<SymbolMetadataCache> {
  const baseline = await apiData<SymbolChanges>("/api/v1/market/symbols/changes");
  if (!isSymbolChanges(baseline)) throw new Error("Invalid symbol changes baseline");
  const symbols = await fetchAllPages<MarketSymbol>("/api/v1/market/symbols");
  if (!symbols.every(isMarketSymbol) || new Set(symbols.map((symbol) => symbol.symbol)).size !== symbols.length) {
    throw new Error("Invalid symbol metadata list");
  }
  const cache: SymbolMetadataCache = {
    schema_version: SYMBOL_METADATA_SCHEMA_VERSION,
    symbols,
    next_since_version: baseline.next_since_version,
    saved_at: Date.now(),
  };
  writeSymbolMetadataCache(cache);
  // The baseline changes request is the validation for this fresh runtime;
  // do not immediately issue a second changes request after bootstrap.
  symbolMetadataInitialValidationDone = true;
  return cache;
}

export function ensureSymbolMetadataCache(): Promise<SymbolMetadataCache> {
  const cached = readSymbolMetadataCache();
  if (cached) return Promise.resolve(cached);
  if (symbolMetadataBootstrapPromise) return symbolMetadataBootstrapPromise;

  symbolMetadataBootstrapPromise = (async () => {
    while (true) {
      const current = readSymbolMetadataCache();
      if (current) return current;
      const token = tryAcquireSymbolBootstrapLock();
      if (token) {
        try {
          const afterLock = readSymbolMetadataCache();
          return afterLock ?? (await bootstrapSymbolMetadata());
        } finally {
          releaseSymbolBootstrapLock(token);
        }
      }
      const fromOtherTab = await waitForSymbolMetadataCache(SYMBOL_BOOTSTRAP_LOCK_MS);
      if (fromOtherTab) return fromOtherTab;
    }
  })().finally(() => {
    symbolMetadataBootstrapPromise = null;
  });
  return symbolMetadataBootstrapPromise;
}

async function syncSymbolMetadataChanges(cache: SymbolMetadataCache): Promise<SymbolMetadataCache> {
  const initialCursor = cache.next_since_version;
  const changesBySymbol = new Map<string, SymbolChange>();
  const seenCursors = new Set<string>([initialCursor]);
  let cursor = initialCursor;
  while (true) {
    const page = await apiData<SymbolChanges>(
      `/api/v1/market/symbols/changes${buildQuery({
        since_version: cursor,
        limit: MARKET_PAGE_SIZE,
      })}`,
    );
    if (!isSymbolChanges(page)) throw new Error("Invalid symbol changes response");
    for (const item of page.changes) changesBySymbol.set(item.symbol, item);
    const nextCursor = page.next_since_version;
    if (!page.has_more) {
      cursor = nextCursor;
      break;
    }
    if (seenCursors.has(nextCursor)) throw new Error("Repeated symbol changes cursor");
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  const changed = [...changesBySymbol]
    .filter(([, change]) => !change.deleted)
    .map(([symbol]) => symbol);
  const metadata: MarketSymbol[] = [];
  for (let index = 0; index < changed.length; index += SYMBOL_BATCH_LIMIT) {
    const symbols = changed.slice(index, index + SYMBOL_BATCH_LIMIT);
    const batch = await apiData<MarketSymbol[]>(
      `/api/v1/market/symbols/batch${buildQuery({ symbols: symbols.join(",") })}`,
    );
    if (!Array.isArray(batch) || !batch.every(isMarketSymbol)) {
      throw new Error("Invalid symbol metadata batch");
    }
    metadata.push(...batch);
  }

  // A listing response, trading event or another tab may have updated metadata
  // while the changes/batch requests were in flight. Keep those newer rows.
  const latest = readSymbolMetadataCache() ?? cache;
  // Another complete sync already advanced the watermark. Adopting its result
  // lets the next cadence resume there without ever moving the cursor back.
  if (latest.next_since_version !== cache.next_since_version) return latest;
  if (changesBySymbol.size === 0) {
    const nextCache = { ...latest, next_since_version: cursor, saved_at: Date.now() };
    writeSymbolMetadataCache(nextCache);
    return nextCache;
  }
  const nextSymbols = new Map(latest.symbols.map((symbol) => [symbol.symbol, symbol]));
  for (const [symbol, change] of changesBySymbol) {
    const current = nextSymbols.get(symbol);
    if (change.deleted && (!current || compareVersion(current.version, change.version) <= 0)) {
      nextSymbols.delete(symbol);
    }
  }
  for (const symbolData of metadata) {
    const current = nextSymbols.get(symbolData.symbol);
    if (current) {
      const versionOrder = compareVersion(current.version, symbolData.version);
      const currentTime = Date.parse(current.updated_at);
      const fetchedTime = Date.parse(symbolData.updated_at);
      if (versionOrder > 0 || (versionOrder === 0 && Number.isFinite(currentTime) &&
        (!Number.isFinite(fetchedTime) || currentTime > fetchedTime))) continue;
    }
    nextSymbols.set(symbolData.symbol, replaceEqualDeep(current, symbolData));
  }

  const nextCache: SymbolMetadataCache = {
    schema_version: SYMBOL_METADATA_SCHEMA_VERSION,
    symbols: latest.symbols.length === nextSymbols.size && latest.symbols.every(row => nextSymbols.get(row.symbol) === row)
      ? latest.symbols : [...nextSymbols.values()],
    next_since_version: cursor,
    saved_at: Date.now(),
  };
  writeSymbolMetadataCache(nextCache);
  return nextCache;
}

export function runSymbolMetadataSync(cache: SymbolMetadataCache): Promise<SymbolMetadataCache> {
  if (symbolMetadataSyncPromise) return symbolMetadataSyncPromise;
  symbolMetadataSyncPromise = syncSymbolMetadataChanges(cache).finally(() => {
    symbolMetadataSyncPromise = null;
  });
  return symbolMetadataSyncPromise;
}

export function runInitialSymbolMetadataValidation(cache: SymbolMetadataCache): Promise<SymbolMetadataCache> {
  if (symbolMetadataInitialValidationDone) return Promise.resolve(cache);
  const validation = runSymbolMetadataSync(cache);
  return validation.then(
    (nextCache) => {
      symbolMetadataInitialValidationDone = true;
      return nextCache;
    },
    (error) => {
      // The attempt is consumed for this JS runtime. A later 60-second tick
      // can retry a transient failure without duplicate Strict Mode requests.
      symbolMetadataInitialValidationDone = true;
      throw error;
    },
  );
}

export function isInitialSymbolMetadataValidationDone(): boolean {
  return symbolMetadataInitialValidationDone;
}
