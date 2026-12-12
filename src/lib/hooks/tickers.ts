"use client";

import { useEffect, useRef } from "react";
import { replaceEqualDeep, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  applySymbolTradingState,
  applyTradePriceOverlay,
  clearTradePriceOverlay,
  clearDeletedSymbolState,
  isMarketState,
  noteMarketStateTime,
  refreshSymbolMetadata,
  writeMarketStateCache,
} from "../market-cache";
import { configureMarketLists, updateMarketData } from "../market/query-data";
import { retainSymbolOrder, symbolSlots } from "../metadata/lookup";
import { isSignedIn } from "../session-mode";
import { fetchAllPages } from "../symbol-metadata";
import type { Instrument, Ticker, WsFrame } from "../types";
import { getSocket } from "../ws";
import { useChannelFrames } from "./socket";

// A guest's market screens poll one ticker request every 5 seconds: 12 of the
// 60 anonymous requests a minute, leaving room for trades, candles, metadata
// sync and a second tab.
export const GUEST_TICKER_POLL_MS = 5_000;

type LiveTicker = Ticker & { deleted?: boolean };

const TICKER_FIELDS = [
  "symbol", "last_price", "curve_spot_price", "market_value", "holder_count", "open", "high", "low",
  "volume_shares", "volume_credit", "change_ppm", "trade_count", "window_start",
] as const satisfies readonly (keyof Ticker)[];

function sameTicker(left: Ticker, right: Ticker): boolean {
  return left === right || TICKER_FIELDS.every((field) => left[field] === right[field]);
}

function snapshotRows(old: Ticker[] | undefined, changed: ReadonlyMap<string, LiveTicker>): Ticker[] {
  const next: Ticker[] = [];
  for (const ticker of changed.values()) {
    if (ticker.deleted) continue;
    let before = old?.[next.length];
    if (old && before?.symbol !== ticker.symbol) {
      // Only index a previous snapshot if the server reordered or added rows.
      const index = symbolSlots(old).get(ticker.symbol);
      before = index === undefined ? undefined : old[index];
    }
    next.push(before && sameTicker(before, ticker) ? before : ticker);
  }
  return old?.length === next.length && old.every((row, index) => row === next[index]) ? old : next;
}

/** Index immutable arrays once. Most frames only replace a handful of prices. */
function patchRows<T extends Ticker>(
  old: T[],
  changed: ReadonlyMap<string, LiveTicker>,
  merge: (row: T, update: Ticker) => T,
  add?: (update: Ticker) => T,
): T[] {
  const slots = symbolSlots(old);
  let next: T[] | undefined;
  let removed = false;
  for (const [symbol, update] of changed) {
    const index = slots.get(symbol);
    if (update.deleted) {
      if (index !== undefined) removed = true;
    } else if (index === undefined) {
      if (add) (next ??= old.slice()).push(add(update));
    } else if (!sameTicker(old[index], update)) {
      next ??= old.slice();
      next[index] = merge(old[index], update);
    }
  }
  if (removed) return (next ?? old).filter(row => !changed.get(row.symbol)?.deleted);
  if (next) retainSymbolOrder(old, next);
  return next ?? old;
}

/** Small deltas use exact keys. Large frames visit only the cached detail views. */
function patchDetails(client: QueryClient, changed: ReadonlyMap<string, LiveTicker>): void {
  let deleted = false;
  for (const ticker of changed.values()) {
    if (!ticker.deleted) continue;
    clearDeletedSymbolState(ticker.symbol);
    deleted = true;
  }
  if (deleted) {
    client.removeQueries({
      queryKey: ["instrument"],
      predicate: ({ queryKey }) => typeof queryKey[1] === "string" && Boolean(changed.get(queryKey[1])?.deleted),
    });
  }
  const patch = (ticker: LiveTicker) => {
    if (ticker.deleted) return;
    updateMarketData<Instrument>(client, ["instrument", ticker.symbol], old =>
      old && replaceEqualDeep(old, applyTradePriceOverlay({ ...old, ...ticker })));
  };
  if (changed.size <= 16) {
    for (const ticker of changed.values()) patch(ticker);
    return;
  }
  for (const { queryKey } of client.getQueryCache().findAll({ queryKey: ["instrument"] })) {
    const ticker = typeof queryKey[1] === "string" && changed.get(queryKey[1]);
    if (ticker) patch(ticker);
  }
}

/**
 * Writes tickers into the ticker cache and every instrument view. A snapshot
 * replaces the cache; anything else (stream updates, polled pages) merges.
 */
export function applyTickers(queryClient: QueryClient, rows: LiveTicker[], snapshot = false): void {
  const changed = new Map<string, LiveTicker>();
  for (const ticker of rows) changed.set(ticker.symbol, ticker);
  configureMarketLists(queryClient);
  updateMarketData<Ticker[]>(queryClient, ["ticker-cache"], (old) => {
    if (snapshot || !old) return snapshotRows(old, changed);
    return patchRows(old, changed, (_, update) => update, update => update);
  });
  updateMarketData<Instrument[]>(queryClient, ["instruments"], old =>
    old && patchRows(old, changed, (row, update) => ({ ...row, ...update })));
  patchDetails(queryClient, changed);
}

/** A poll can finish after the socket has already resumed ownership of prices. */
export function applyPolledTickers(client: QueryClient, rows: Ticker[], signal: AbortSignal): void {
  if (signal.aborted || (isSignedIn() && getSocket("public").getStatus() === "open")) return;
  applyTickers(client, rows);
}

export function useTickerStream(enabled = true) {
  const queryClient = useQueryClient();
  const revision = useRef(0);
  const recoveryRequested = useRef(false);
  const recovery = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      revision.current += 1;
      recoveryRequested.current = false;
      recovery.current?.abort();
    };
  }, [enabled]);
  const applyFrame = (frame: WsFrame) => {
    if (!Array.isArray(frame.data)) return;
    applyTickers(queryClient, frame.data as LiveTicker[], frame.type === "snapshot");
  };
  useChannelFrames("public", enabled ? "tickers" : null, (frame) => {
    revision.current += 1;
    recoveryRequested.current = false;
    recovery.current?.abort();
    applyFrame(frame);
  }, () => {
    clearTradePriceOverlay();
    // Reconcile once per outage. A newer live frame always wins over this REST read.
    if (recoveryRequested.current) return;
    recoveryRequested.current = true;
    const beforeFetch = revision.current;
    const controller = new AbortController();
    recovery.current = controller;
    void fetchAllPages<Ticker>("/api/v1/market/tickers", controller.signal).then((data) => {
      if (revision.current !== beforeFetch) return;
      applyFrame({ type: "snapshot", stream: "tickers", data });
    }).catch(() => {
      // Preserve the last prices until the socket delivers its next snapshot.
    });
  });
}

export function useMarketStateStream(enabled = true) {
  const queryClient = useQueryClient();
  useChannelFrames("public", enabled ? "market_state" : null, (frame) => {
    const raw = frame.data as Record<string, unknown> | undefined;
    if (!raw) return;
    if (typeof raw.symbol === "string") {
      if (raw.state !== "TRADING" && raw.state !== "HALTED" && raw.state !== "DELIST_PENDING" && raw.state !== "DELISTED") return;
      applySymbolTradingState(
        queryClient,
        raw.symbol,
        raw.state,
        typeof raw.reason === "string" ? raw.reason : null,
        typeof raw.halted_at === "string" ? raw.halted_at : null,
        typeof raw.halted_until === "string" ? raw.halted_until : null,
        typeof raw.updated_at === "string" ? raw.updated_at : typeof raw.changed_at === "string" ? raw.changed_at : null,
        undefined,
        typeof raw.version === "string" || typeof raw.version === "number" ? raw.version : undefined,
      );
      void refreshSymbolMetadata(queryClient, raw.symbol);
      return;
    }
    if (!isMarketState(raw)) return;
    const marketState = raw;
    noteMarketStateTime(marketState);
    queryClient.setQueryData(["market-state"], marketState);
    writeMarketStateCache(marketState);
  }, () => void queryClient.invalidateQueries({ queryKey: ["market-state"] }));
}
