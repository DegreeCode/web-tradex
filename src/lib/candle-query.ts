import type { QueryClient } from "@tanstack/react-query";
import { ApiError, apiPage, buildQuery } from "./api";
import {
  candleClockTimestamp, candleSnapshotFrom, candleSnapshotTo, reconcileCandleSnapshot,
  type CandlePage,
} from "./candle-data";
import { accumulateCandles } from "./candles/page";
import { candleFetchTrades, candleTradeRuntimes, type CandleFetchBuffer } from "./candle-cache";
import type { Candle, CandleInterval, Page } from "./types";

/** One cancellable REST snapshot, including every page needed for recovery. */
export async function fetchCandleSnapshot(
  queryClient: QueryClient,
  symbol: string | undefined,
  interval: CandleInterval,
  limit: number,
  signedIn: boolean,
  signal: AbortSignal,
): Promise<CandlePage> {
  const queryKey = ["candles", symbol, interval, limit] as const;
  const current = queryClient.getQueryData<CandlePage>(queryKey);
  // Synthetic clock ticks are not evidence that we received real candles.
  const runtime = signedIn && symbol ? candleTradeRuntimes.get(symbol) : undefined;
  const recoveryFrom = runtime?.recoveryFrom;
  const from = candleSnapshotFrom(current, interval, recoveryFrom);
  const to = candleSnapshotTo(current, Date.now(), runtime?.latestTradeTimestamp);
  const pending: CandleFetchBuffer = [];
  pending.syncedThrough = to;
  const fetchKey = queryClient.defaultQueryOptions({ queryKey }).queryHash;
  candleFetchTrades.set(fetchKey, pending);
  try {
    let cursor: string | undefined;
    const fetched = new Map<number, Candle>();
    let page: Page<Candle>;
    const seenCursors = new Set<string>();
    do {
      page = await apiPage<Candle>(
        `/api/v1/market/symbols/${encodeURIComponent(symbol ?? "")}/candles${buildQuery({
          interval, limit, from, to, cursor,
        })}`,
        { signal },
      );
      // Finish the recovery range so preserving the old history cursor cannot
      // skip real rows. Materialization archives rows outside the live window.
      accumulateCandles(fetched, page.data);
      cursor = from && page.page.has_more ? page.page.next_cursor ?? undefined : undefined;
      if (cursor) {
        // A partial range cannot advance the synchronization watermark.
        if (seenCursors.has(cursor)) throw new ApiError(200, "INVALID_RESPONSE", "캔들 목록의 페이지가 반복됐어요");
        seenCursors.add(cursor);
      }
    } while (cursor);
    // Keep the older-history cursor: this request only advances the newest end.
    const latest = queryClient.getQueryData<CandlePage>(queryKey);
    const result = reconcileCandleSnapshot(latest, { ...page, data: [...fetched.values()] }, interval,
      to, pending, from, candleClockTimestamp(Date.now()));
    if (runtime && runtime.recoveryFrom === recoveryFrom) runtime.recoveryFrom = undefined;
    return result;
  } finally {
    if (candleFetchTrades.get(fetchKey) === pending) candleFetchTrades.delete(fetchKey);
  }
}
