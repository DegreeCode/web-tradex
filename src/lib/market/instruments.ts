import { metadataFor, symbolSlots } from "../metadata/lookup";
import { updateMarketData } from "./query-data";
import type { MarketSymbol, Ticker, Instrument } from "../types";
import type { QueryClient } from "@tanstack/react-query";
import { applyTradePriceOverlay, lastTradingEventTimestamps, GLOBAL_EVENT_KEY, tradePriceOverlays } from "./state";
import type { SymbolMetadataCache } from "../symbol-metadata";
import { candleRuntime, candleTradeRuntimes } from "../candle-cache";
import { isSignedIn } from "../session-mode";
import { getSocket } from "../ws";
import { reconcileDisclosureListings } from "../disclosure-cache";

// ---------------------------------------------------------------------------
// Instruments: symbol metadata + ticker, with the newest trade price on top.
// ---------------------------------------------------------------------------
export function composeInstrument(symbol: MarketSymbol, ticker?: Ticker): Instrument {
  return {
    ...symbol,
    symbol: symbol.symbol,
    last_price: ticker?.last_price ?? "0",
    curve_spot_price: ticker?.curve_spot_price ?? "0",
    market_value: ticker?.market_value ?? "0",
    holder_count: ticker?.holder_count ?? 0,
    open: ticker?.open ?? "0",
    high: ticker?.high ?? "0",
    low: ticker?.low ?? "0",
    volume_shares: ticker?.volume_shares ?? "0",
    volume_credit: ticker?.volume_credit ?? "0",
    change_ppm: ticker?.change_ppm ?? 0,
    trade_count: ticker?.trade_count ?? 0,
    window_start: ticker?.window_start ?? "",
  };
}

// Ticker merges supply row sharing directly; metadata writes must preserve it too.
function retainInstrument(previous: Instrument | undefined, next: Instrument): Instrument {
  if (!previous) return next;
  const keys = Object.keys(next) as (keyof Instrument)[];
  if (keys.length !== Object.keys(previous).length) return next;
  return keys.every((key) => key === "tags"
    ? previous.tags.length === next.tags.length && previous.tags.every((tag, index) => tag === next.tags[index])
    : previous[key] === next[key]) ? previous : next;
}

function retainInstrumentRows(previous: Instrument[] | undefined, next: Instrument[]): Instrument[] {
  return previous?.length === next.length && previous.every((row, index) => row === next[index]) ? previous : next;
}

function tickersBySymbol(queryClient: QueryClient): Map<string, Ticker> {
  const tickers = queryClient.getQueryData<Ticker[]>(["ticker-cache"]) ?? [];
  return new Map(tickers.map((ticker) => [ticker.symbol, ticker]));
}

export function composeCachedInstruments(symbols: MarketSymbol[], queryClient: QueryClient): Instrument[] {
  const tickers = tickersBySymbol(queryClient);
  const old = queryClient.getQueryData<Instrument[]>(["instruments"]);
  const previous = new Map(old?.map((row) => [row.symbol, row]));
  return retainInstrumentRows(old, symbols.map((symbol) =>
    retainInstrument(previous.get(symbol.symbol), composeInstrument(symbol, tickers.get(symbol.symbol))),
  ));
}

export function findCachedTicker(queryClient: QueryClient, symbol: string): Ticker | undefined {
  const tickers = queryClient.getQueryData<Ticker[]>(["ticker-cache"]);
  const index = tickers && symbolSlots(tickers).get(symbol);
  return index === undefined ? undefined : tickers?.[index];
}

// A reused symbol has independent trade sequences, ticker values and history
// cursors. Cancel old requests before starting the new listing's first page.
function reconcileListings(client: QueryClient, symbols: MarketSymbol[], previous?: SymbolMetadataCache | null) {
  const relisted = reconcileDisclosureListings(client, symbols, previous);
  if (!relisted.size) return;
  updateMarketData<Ticker[]>(client, ["ticker-cache"], rows =>
    rows?.filter(row => !relisted.has(row.symbol)),
  );
  // A new quote may have arrived before the metadata. One fresh snapshot
  // restores every cleared symbol even if its price never changes again.
  const socket = isSignedIn() ? getSocket("public") : undefined;
  socket?.resubscribe("tickers");
  for (const symbol of relisted) {
    tradePriceOverlays.delete(symbol);
    if (candleTradeRuntimes.delete(symbol)) {
      candleRuntime(symbol);
      socket?.resubscribe(`trades:${symbol}`);
    }
  }
  void client.resetQueries({
    predicate: ({ queryKey: [root, symbol] }) => typeof symbol === "string" && relisted.has(symbol) &&
      (root === "candles" || root === "symbol-trades" || root === "ticker"),
  });
}

function sameListing(symbol: MarketSymbol, previous?: Instrument) {
  return previous?.listing_sequence === symbol.listing_sequence ? previous : undefined;
}

/** Re-composes a mounted instrument detail; unmounted symbols compose on demand. */
function updateInstrumentDetail(queryClient: QueryClient, symbol: MarketSymbol, ticker: Ticker | undefined) {
  updateMarketData<Instrument>(queryClient, ["instrument", symbol.symbol], old =>
    old && retainInstrument(old, applyTradePriceOverlay(composeInstrument(symbol, ticker ?? sameListing(symbol, old)))),
  );
}

const appliedMetadata = new WeakMap<QueryClient, MarketSymbol[]>();

function pruneDeletedSymbols(queryClient: QueryClient, retained: ReadonlyMap<string, number>): void {
  for (const key of lastTradingEventTimestamps.keys()) {
    if (key !== GLOBAL_EVENT_KEY && !retained.has(key)) lastTradingEventTimestamps.delete(key);
  }
  for (const key of tradePriceOverlays.keys()) {
    if (!retained.has(key)) tradePriceOverlays.delete(key);
  }
  updateMarketData<Ticker[]>(queryClient, ["ticker-cache"], (old) =>
    old?.some((ticker) => !retained.has(ticker.symbol))
      ? old.filter((ticker) => retained.has(ticker.symbol))
      : old,
  );
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] === "instrument" &&
      typeof query.queryKey[1] === "string" && !retained.has(query.queryKey[1]),
  });
}

/** Share pruning, disclosure reconciliation and the ticker index across a snapshot transition. */
export function applyMetadataTransition(
  queryClient: QueryClient,
  previous: SymbolMetadataCache | null | undefined,
  next: SymbolMetadataCache,
  includeList = true,
): void {
  const old = queryClient.getQueryData<Instrument[]>(["instruments"]);
  const composeList = includeList && (!old || appliedMetadata.get(queryClient) !== next.symbols);
  const patchDetails = previous !== undefined && previous?.symbols !== next.symbols;
  if (!composeList && !patchDetails) return;
  pruneDeletedSymbols(queryClient, symbolSlots(next.symbols));
  reconcileListings(queryClient, next.symbols, previous);
  const tickers = tickersBySymbol(queryClient);
  const previousRows = composeList ? new Map(old?.map(row => [row.symbol, row])) : undefined;
  const list = composeList ? [] as Instrument[] : undefined;
  for (const symbol of next.symbols) {
    const ticker = tickers.get(symbol.symbol);
    if (list) {
      const prior = previousRows?.get(symbol.symbol);
      list.push(retainInstrument(prior, composeInstrument(symbol, ticker ?? sameListing(symbol, prior))));
    }
    if (patchDetails) {
      const before = metadataFor(previous, symbol.symbol);
      if (!before || before.listing_sequence !== symbol.listing_sequence || before.version !== symbol.version || before.updated_at !== symbol.updated_at ||
          before.state !== symbol.state) updateInstrumentDetail(queryClient, symbol, ticker);
    }
  }
  if (list) {
    updateMarketData<Instrument[]>(queryClient, ["instruments"], () => retainInstrumentRows(old, list));
    appliedMetadata.set(queryClient, next.symbols);
  }
}

export function applySymbolMetadataCache(queryClient: QueryClient, cache: SymbolMetadataCache): void {
  applyMetadataTransition(queryClient, undefined, cache);
}

export function applySymbolMetadataDelta(
  queryClient: QueryClient, previous: SymbolMetadataCache | null, next: SymbolMetadataCache,
): void {
  applyMetadataTransition(queryClient, previous, next, false);
}

export function applySymbolToQueryCaches(queryClient: QueryClient, symbol: MarketSymbol): void {
  reconcileListings(queryClient, [symbol]);
  const ticker = findCachedTicker(queryClient, symbol.symbol);
  updateMarketData<Instrument[]>(queryClient, ["instruments"], (old) => {
    if (!old) return old;
    const index = symbolSlots(old).get(symbol.symbol);
    if (index === undefined) return [...old, applyTradePriceOverlay(composeInstrument(symbol, ticker))];
    const row = old[index];
    const next = retainInstrument(row, applyTradePriceOverlay(composeInstrument(symbol, ticker ?? sameListing(symbol, row))));
    if (row === next) return old;
    const list = old.slice();
    list[index] = next;
    return list;
  });
  updateInstrumentDetail(queryClient, symbol, ticker);
}
