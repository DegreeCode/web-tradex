import type { Candle, CandleInterval, Page } from "../types";
import {
  MAX_MATERIALIZED_CANDLE_BUCKETS,
  candleBucketTimestamp,
  parseTime,
  CANDLE_FIXED_INTERVAL_MS,
  previousCandleBucketTimestamp,
  SEOUL_FIXED_SINCE,
} from "./buckets";
import { type CandlePage, mergeCandles } from "./page";

// Cache validity by immutable array identity, not by page metadata: Query's
// structural sharing can replace arrays, in which case we validate them again.
const materializedIntervals = new WeakMap<Candle[], CandleInterval>();

export function rememberMaterializedData(data: Candle[], interval: CandleInterval): Candle[] {
  materializedIntervals.set(data, interval);
  return data;
}

export function isMaterializedData(data: Candle[], interval: CandleInterval): boolean {
  if (materializedIntervals.get(data) === interval) return true;
  if (data.length === 0 || data.length > MAX_MATERIALIZED_CANDLE_BUCKETS) return false;
  const newest = candleBucketTimestamp(data[0].timestamp, interval);
  if (!newest || parseTime(newest) !== parseTime(data[0].timestamp)) return false;
  const fixed = CANDLE_FIXED_INTERVAL_MS[interval];
  for (let index = 0; index < data.length; index += 1) {
    if (data[index].interval !== interval) return false;
    if (index === 0) continue;
    const expected = fixed
      ? parseTime(data[index - 1].timestamp) - fixed
      : parseTime(previousCandleBucketTimestamp(data[index - 1].timestamp, interval) ?? "");
    if (parseTime(data[index].timestamp) !== expected) return false;
  }
  // Structural sharing (or an older cached page) can supply a contiguous array
  // whose flats are stale. Contiguity alone is not proof of valid price data.
  for (let index = data.length - 1; index >= 0; index -= 1) {
    const candle = data[index];
    if (!candle.synthetic) continue;
    const close = data[index + 1]?.close ?? candle.close;
    if (candle.open !== close || candle.high !== close || candle.low !== close || candle.close !== close ||
      candle.volume_shares !== "0" || candle.volume_credit !== "0" || candle.trade_count !== 0) return false;
  }
  rememberMaterializedData(data, interval);
  return true;
}

export function flatCandle(previous: Candle, interval: CandleInterval, timestamp: string): Candle {
  return {
    symbol: previous.symbol, interval, timestamp,
    open: previous.close, high: previous.close, low: previous.close, close: previous.close,
    volume_shares: "0", volume_credit: "0", trade_count: 0, synthetic: true,
  };
}

interface FilledCandleData {
  data: Candle[];
  history: Candle[];
}

function fillCandleGaps(
  candles: Candle[],
  interval: CandleInterval,
  throughTimestamp?: string,
): FilledCandleData {
  const byTimestamp = new Map<number, Candle>();
  // A materialized cache may contain thousands of flats. Only its endpoints
  // matter: the carry-in seed and the displayed horizon. Interior flats contain
  // no evidence and will be rebuilt, so do not bucket/sort/memoize all of them.
  let oldestSynthetic: Candle | undefined;
  let newestSynthetic: Candle | undefined;
  const observations: Candle[] = [];
  for (const candle of candles) {
    if (!candle.synthetic) { observations.push(candle); continue; }
    const time = parseTime(candle.timestamp);
    if (!Number.isFinite(time)) continue;
    if (!oldestSynthetic || time < parseTime(oldestSynthetic.timestamp)) oldestSynthetic = candle;
    if (!newestSynthetic || time > parseTime(newestSynthetic.timestamp)) newestSynthetic = candle;
  }
  if (oldestSynthetic) observations.push(oldestSynthetic);
  if (newestSynthetic && newestSynthetic !== oldestSynthetic) observations.push(newestSynthetic);
  for (const candle of observations) {
    const bucket = candleBucketTimestamp(candle.timestamp, interval);
    if (!bucket) continue;
    const time = parseTime(bucket);
    if (!candle.synthetic || !byTimestamp.has(time)) {
      byTimestamp.set(time, candle.timestamp === bucket && candle.interval === interval
        ? candle : { ...candle, interval, timestamp: bucket });
    }
  }
  const sorted = [...byTimestamp].sort(([left], [right]) => left - right);
  if (!sorted.length) return { data: [], history: [] };

  // Retain only the oldest synthetic as a carry-in when its real predecessor
  // has rolled out. Any earlier real history supersedes that carry-in.
  const seeds = sorted.filter(([, candle], index) => !candle.synthetic || index === 0);
  let seedIndex = seeds.length - 1;
  const requestedBucket = throughTimestamp ? candleBucketTimestamp(throughTimestamp, interval) : null;
  let cursor = Math.max(sorted[sorted.length - 1][0], requestedBucket ? parseTime(requestedBucket) : -Infinity);
  const descending: Candle[] = [];
  const step = CANDLE_FIXED_INTERVAL_MS[interval] ?? (interval === "1d" ? 86_400_000 : interval === "1w" ? 604_800_000 : undefined);
  while (Number.isFinite(cursor) && descending.length < MAX_MATERIALIZED_CANDLE_BUCKETS) {
    while (seedIndex >= 0 && seeds[seedIndex][0] > cursor) seedIndex--;
    if (seedIndex < 0) break;
    const [seedTime, seed] = seeds[seedIndex];
    descending.push(seedTime === cursor && !seed.synthetic ? seed : flatCandle(seed, interval, new Date(cursor).toISOString()));
    // Walk a numeric cursor once. Avoid 5,000 Intl calls, memo entries, parses
    // and binary searches on every sparse initial fetch or refetch.
    cursor = step && cursor - step >= SEOUL_FIXED_SINCE
      ? cursor - step
      : parseTime(previousCandleBucketTimestamp(new Date(cursor).toISOString(), interval) ?? "");
  }
  if (!descending.length) {
    return { data: [], history: sorted.filter(([, candle]) => !candle.synthetic).reverse().map(([, candle]) => candle) };
  }
  const oldestTime = parseTime(descending[descending.length - 1].timestamp);
  return {
    data: rememberMaterializedData(descending, interval),
    history: sorted.filter(([time, candle]) => !candle.synthetic && time < oldestTime)
      .reverse().map(([, candle]) => candle),
  };
}

/** Fill a contiguous live window and archive every older real row. */
export function materializeCandlePage(
  page: CandlePage,
  interval: CandleInterval,
  throughTimestamp?: string,
): CandlePage {
  // The newest archived real row can supersede a synthetic carry-in seed.
  const seed = page.history?.[0];
  const observations = seed ? [seed, ...page.data] : page.data;
  const filled = fillCandleGaps(observations, interval, throughTimestamp);
  const outgoing = filled.history;
  const history = outgoing.length && !(outgoing.length === 1 && outgoing[0] === seed)
    ? mergeCandles(page.history ?? [], outgoing) : page.history;
  return { ...page, data: filled.data, history: history?.length ? history : undefined };
}

/**
 * Replaces the bounded live window. `history` holds real candles from older
 * REST pages and is never trimmed; the cursor stays exactly as the server
 * reported it, so loading can continue past the live-window cap.
 */
export function replaceCandlePageData(
  page: CandlePage,
  data: Candle[],
  history = page.history,
): CandlePage {
  const oldest = data.at(-1);
  const oldestTime = oldest ? parseTime(oldest.timestamp) : -Infinity;
  if (materializedIntervals.has(page.data)) {
    // A validated descending window can only lose a suffix. A same-bucket
    // trade checks one boundary, regardless of how much history is loaded.
    let start = page.data.length;
    while (start > 0 && parseTime(page.data[start - 1].timestamp) < oldestTime) start--;
    if (start < page.data.length) {
      const outgoing = page.data.slice(start).filter(candle => !candle.synthetic);
      if (outgoing.length) history = mergeCandles(history ?? [], outgoing);
    }
  } else {
    const outgoing = page.data.filter(candle => !candle.synthetic && parseTime(candle.timestamp) < oldestTime);
    if (outgoing.length) history = mergeCandles(history ?? [], outgoing);
  }
  if (data === page.data && history === page.history) return page;
  return {
    ...page,
    data,
    ...(history && history.length > 0 ? { history } : { history: undefined }),
  };
}

/**
 * Appends an older REST page. The live window stays contiguous and bounded,
 * while real candles beyond it are kept in `history` for the chart to show.
 */
export function appendCandleHistoryWithGaps(
  current: CandlePage,
  older: Page<Candle>,
  interval: CandleInterval,
): CandlePage {
  // `older` is the first argument so the newer live overlap keeps its values.
  const merged = mergeCandles(older.data, current.data);
  const materialized = materializeCandlePage({ ...current, data: merged }, interval);
  return { ...materialized, page: older.page, historyLoaded: true };
}

/** Clock-only changes preserve REST synchronization and never invent a seed. */
export function advanceCandlePage(
  page: CandlePage,
  interval: CandleInterval,
  now: string,
): CandlePage {
  const latest = page.data[0];
  const bucket = candleBucketTimestamp(now, interval);
  if (!latest || !bucket || parseTime(bucket) <= parseTime(latest.timestamp)) return page;
  if (!isMaterializedData(page.data, interval)) return materializeCandlePage(page, interval, now);
  return replaceCandlePageData(page, advanceMaterializedData(page.data, interval, bucket));
}

export function advanceMaterializedData(window: Candle[], interval: CandleInterval, bucket: string): Candle[] {
  const latest = window[0];
  // Walk only the new tail. A long hidden period still does at most one window
  // of work, starting from now rather than iterating every elapsed bucket.
  const appended: Candle[] = [];
  let cursor: string | null = bucket;
  while (cursor && parseTime(cursor) > parseTime(latest.timestamp) &&
    appended.length < MAX_MATERIALIZED_CANDLE_BUCKETS) {
    appended.push(flatCandle(latest, interval, cursor));
    cursor = previousCandleBucketTimestamp(cursor, interval);
  }
  const data = appended.concat(window.slice(0, MAX_MATERIALIZED_CANDLE_BUCKETS - appended.length));
  return rememberMaterializedData(data, interval);
}
