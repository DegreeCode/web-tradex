import { type CandlePage, mergeCandles } from "./page";
import {
  candleClockTimestamp,
  parseTime,
  candleBucketTimestamp,
} from "./buckets";
import {
  compareTradeTimestamps,
  type OrderedCandle,
  type BufferedCandleTrade,
  compareTradeOrder,
  orderOf,
  replayBufferedTrade,
} from "./trade";
import type { CandleInterval, Page, Candle } from "../types";
import { materializeCandlePage } from "./window";

/** Include every already-applied WS trade even if the client clock is behind.
 * Never use a future client timestamp as a REST synchronization watermark. */
export function candleSnapshotTo(page: CandlePage | undefined, now: number, observedTimestamp?: string): string {
  let to = candleClockTimestamp(now);
  if (page?.syncedThrough && compareTradeTimestamps(page.syncedThrough, to) > 0) to = page.syncedThrough;
  let latest = observedTimestamp;
  for (const candle of page?.data ?? []) {
    const order = (candle as OrderedCandle).tradeOrder;
    const last = order?.latestTimestamp ?? order?.last.timestamp;
    if (last && (!latest || compareTradeTimestamps(last, latest) > 0)) latest = last;
  }
  if (!latest || compareTradeTimestamps(latest, to) < 0) return to;
  // The exclusive bound must survive PostgreSQL's microsecond precision.
  // Adding just a nanosecond can truncate back to the trade being fetched.
  const micros = Number((latest.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6)) + 1;
  return new Date(parseTime(latest) + Math.floor(micros / 1_000)).toISOString().replace(
    /Z$/, `${String(micros % 1_000).padStart(3, "0")}000Z`,
  );
}

/** Recovery must include the ambiguous bucket, not just the newest real one. */
export function candleSnapshotFrom(page: CandlePage | undefined, interval: CandleInterval, recoveryFrom?: string): string | undefined {
  // The clock can roll every real candle into history. This is still a
  // recovery with an existing history cursor, not a first-page bootstrap.
  const latest = page?.data.find(candle => !candle.synthetic)?.timestamp ?? page?.history?.[0]?.timestamp;
  // A late WS event buffered during this fetch may predate the newest real
  // bucket. Fetch every bucket not already covered by the previous snapshot.
  const synced = page?.syncedThrough ? candleBucketTimestamp(page.syncedThrough, interval) : undefined;
  const start = latest && synced && compareTradeTimestamps(synced, latest) < 0 ? synced : latest;
  const recovery = recoveryFrom ? candleBucketTimestamp(recoveryFrom, interval) : undefined;
  return recovery && (!start || compareTradeTimestamps(recovery, start) < 0) ? recovery : start;
}

// The original merge sorted raw timestamps newest first before filling buckets.
// Within one bucket a real row wins, then the earliest timestamp, then the last
// observation at that timestamp. Keeping that winner leaves just the bucket sort.
function snapshotObservations(current: Candle[], fetched: Candle[], interval: CandleInterval): Candle[] {
  const byBucket = new Map<string, Candle>();
  for (const rows of [current, fetched]) {
    for (const row of rows) {
      const bucket = candleBucketTimestamp(row.timestamp, interval);
      if (!bucket) return mergeCandles(current, fetched);
      const prior = byBucket.get(bucket);
      if (prior) {
        if (row.synthetic && !prior.synthetic) continue;
        if (Boolean(row.synthetic) === Boolean(prior.synthetic) &&
            parseTime(row.timestamp) > parseTime(prior.timestamp)) continue;
      }
      byBucket.set(bucket, row);
    }
  }
  return [...byBucket.values()];
}

/** A single reconciliation path for REST and its buffered, exclusive-to replay. */
export function reconcileCandleSnapshot(
  current: CandlePage | undefined,
  fetched: Page<Candle>,
  interval: CandleInterval,
  to: string,
  pending: BufferedCandleTrade[],
  from?: string,
  throughTimestamp?: string,
): CandlePage {
  let result = materializeCandlePage({
    data: snapshotObservations(current?.data ?? [], fetched.data, interval),
    history: current?.history,
    page: from && current ? current.page : fetched.page,
    historyLoaded: current?.historyLoaded,
    syncedThrough: to,
  }, interval, throughTimestamp);
  const ordered = pending.length > 1 ? [...pending].sort((a, b) => compareTradeOrder(
    orderOf(a, a.candleTradeCount !== undefined), orderOf(b, b.candleTradeCount !== undefined),
  )) : pending;
  const replayed = new Set<number>();
  for (const trade of ordered) {
    if (compareTradeTimestamps(trade.timestamp, to) < 0 || replayed.has(trade.sequence)) continue;
    replayed.add(trade.sequence);
    result = replayBufferedTrade(result, interval, trade);
  }
  return result;
}
