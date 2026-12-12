import { CANDLE_INTERVALS } from "../candle-intervals";
import type { CandleInterval } from "../types";

// Live trades re-merge the same cached timestamps over and over; parsing each
// ISO string once keeps that merge cheap. Bounded like the bucket memo below.
const MAX_MEMOIZED_TIMES = 10_000;

const timeMemo = new Map<string, number>();

/** Date.parse with a bounded memo for the timestamps a candle page repeats. */
export function parseTime(timestamp: string): number {
  let time = timeMemo.get(timestamp);
  if (time === undefined) {
    time = Date.parse(timestamp);
    if (timeMemo.size >= MAX_MEMOIZED_TIMES) timeMemo.clear();
    timeMemo.set(timestamp, time);
  }
  return time;
}

// The API documents Asia/Seoul as the default APP_TIMEZONE. Candle timestamps
// are emitted as UTC instants, so bucket arithmetic is performed in this zone.
const CANDLE_APP_TIMEZONE = "Asia/Seoul";

export const CANDLE_FIXED_INTERVAL_MS: Partial<Record<CandleInterval, number>> = {
  "1s": 1_000,
  "1m": 60_000,
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "30m": 30 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
};


const CANDLE_ORIGIN_LOCAL_MS = Date.UTC(2000, 0, 1);

// Bound live merging and synthetic gap filling (about 3.5 days at 1m).
// Real rows outside this window accumulate separately in history.
export const MAX_MATERIALIZED_CANDLE_BUCKETS = 5_000;

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

// Seoul has had no offset changes since 1988. Preserve the Intl fallback for
// older dates, but avoid timezone formatting for every modern market bucket.
const SEOUL_OFFSET_MS = 9 * 60 * 60_000;

export const SEOUL_FIXED_SINCE = Date.UTC(1989, 0, 1);

const candleTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CANDLE_APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function zonedParts(date: Date): ZonedDateParts {
  if (date.getTime() >= SEOUL_FIXED_SINCE) return localPartsAtUtcMillis(date.getTime() + SEOUL_OFFSET_MS);
  const values: Partial<ZonedDateParts> = {};
  for (const part of candleTimeFormatter.formatToParts(date)) {
    if (part.type !== "literal") values[part.type as keyof ZonedDateParts] = Number(part.value);
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 0,
    day: values.day ?? 0,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

function localPartsAtUtcMillis(localMillis: number): ZonedDateParts {
  const date = new Date(localMillis);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
  };
}

function localPartsToInstant(parts: ZonedDateParts): number {
  const target = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  if (target >= SEOUL_FIXED_SINCE + SEOUL_OFFSET_MS) return target - SEOUL_OFFSET_MS;
  let instant = target;
  // Solve the timezone offset from the target local fields instead of relying
  // on the browser's local timezone. A second pass handles DST transitions.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const observed = zonedParts(new Date(instant));
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    instant += target - observedAsUtc;
  }
  return instant;
}

function localMillisToTimestamp(localMillis: number): string {
  return new Date(localPartsToInstant(localPartsAtUtcMillis(localMillis))).toISOString();
}

// Fetch/history normalization reuses bucket boundaries. Keep a bounded memo,
// particularly for the historical timezone fallback; live updates compute only
// the new tail and full materialization walks a numeric cursor.
const MAX_MEMOIZED_BUCKETS = 10_000;

const bucketMemo = new Map<string, string | null>();

function memoizedBucket(
  kind: "bucket" | "previous",
  timestamp: string,
  interval: CandleInterval,
  compute: () => string | null,
): string | null {
  const key = `${kind}|${interval}|${timestamp}`;
  const cached = bucketMemo.get(key);
  if (cached !== undefined) return cached;
  const value = compute();
  if (bucketMemo.size >= MAX_MEMOIZED_BUCKETS) bucketMemo.clear();
  bucketMemo.set(key, value);
  return value;
}

export function candleBucketTimestamp(timestamp: string, interval: CandleInterval): string | null {
  return memoizedBucket("bucket", timestamp, interval, () => computeCandleBucketTimestamp(timestamp, interval));
}

export function previousCandleBucketTimestamp(timestamp: string, interval: CandleInterval): string | null {
  return memoizedBucket("previous", timestamp, interval, () => computePreviousCandleBucketTimestamp(timestamp, interval));
}

function computeCandleBucketTimestamp(timestamp: string, interval: CandleInterval): string | null {
  const instant = parseTime(timestamp);
  if (!Number.isFinite(instant)) return null;
  const fixed = CANDLE_FIXED_INTERVAL_MS[interval];
  if (fixed && instant >= SEOUL_FIXED_SINCE) {
    return new Date(Math.floor((instant + SEOUL_OFFSET_MS - CANDLE_ORIGIN_LOCAL_MS) / fixed) * fixed +
      CANDLE_ORIGIN_LOCAL_MS - SEOUL_OFFSET_MS).toISOString();
  }
  const local = zonedParts(new Date(instant));
  const localMillis = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  let bucketLocalMillis: number;
  const fixedSize = CANDLE_FIXED_INTERVAL_MS[interval];
  if (fixedSize) {
    bucketLocalMillis =
      CANDLE_ORIGIN_LOCAL_MS + Math.floor((localMillis - CANDLE_ORIGIN_LOCAL_MS) / fixedSize) * fixedSize;
  } else if (interval === "1d") {
    bucketLocalMillis = Date.UTC(local.year, local.month - 1, local.day);
  } else if (interval === "1w") {
    const dayOfWeek = new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay();
    const daysFromMonday = (dayOfWeek + 6) % 7;
    bucketLocalMillis = Date.UTC(local.year, local.month - 1, local.day - daysFromMonday);
  } else if (interval === "1M") {
    bucketLocalMillis = Date.UTC(local.year, local.month - 1, 1);
  } else if (interval === "1y") {
    bucketLocalMillis = Date.UTC(local.year, 0, 1);
  } else {
    return null;
  }
  return localMillisToTimestamp(bucketLocalMillis);
}

function computePreviousCandleBucketTimestamp(timestamp: string, interval: CandleInterval): string | null {
  const instant = parseTime(timestamp);
  if (!Number.isFinite(instant)) return null;
  const step = CANDLE_FIXED_INTERVAL_MS[interval] ?? (interval === "1d" ? 86_400_000 : interval === "1w" ? 604_800_000 : undefined);
  if (step && instant - step >= SEOUL_FIXED_SINCE) return new Date(instant - step).toISOString();
  const local = zonedParts(new Date(instant));
  const localMillis = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  const fixedSize = CANDLE_FIXED_INTERVAL_MS[interval];
  if (fixedSize) return localMillisToTimestamp(localMillis - fixedSize);
  if (interval === "1d") return localMillisToTimestamp(Date.UTC(local.year, local.month - 1, local.day - 1));
  if (interval === "1w") return localMillisToTimestamp(Date.UTC(local.year, local.month - 1, local.day - 7));
  if (interval === "1M") return localMillisToTimestamp(Date.UTC(local.year, local.month - 2, 1));
  if (interval === "1y") return localMillisToTimestamp(Date.UTC(local.year - 1, 0, 1));
  return null;
}

/** Next boundary in APP timezone, including variable-length calendar buckets. */
export function nextCandleBucketTimestamp(timestamp: string, interval: CandleInterval): string | null {
  const bucket = candleBucketTimestamp(timestamp, interval);
  if (!bucket) return null;
  const step = CANDLE_FIXED_INTERVAL_MS[interval] ?? (interval === "1d" ? 86_400_000 : interval === "1w" ? 604_800_000 : undefined);
  if (step && parseTime(bucket) >= SEOUL_FIXED_SINCE) return new Date(parseTime(bucket) + step).toISOString();
  const local = zonedParts(new Date(bucket));
  const millis = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  const fixed = CANDLE_FIXED_INTERVAL_MS[interval];
  if (fixed) return localMillisToTimestamp(millis + fixed);
  if (interval === "1d") return localMillisToTimestamp(Date.UTC(local.year, local.month - 1, local.day + 1));
  if (interval === "1w") return localMillisToTimestamp(Date.UTC(local.year, local.month - 1, local.day + 7));
  if (interval === "1M") return localMillisToTimestamp(Date.UTC(local.year, local.month, 1));
  if (interval === "1y") return localMillisToTimestamp(Date.UTC(local.year + 1, 0, 1));
  return null;
}

export function isCandleInterval(value: unknown): value is CandleInterval {
  return typeof value === "string" && CANDLE_INTERVALS.includes(value as CandleInterval);
}

// Three seconds covers the supported ±2s client skew with one second of grace.
// This is a conservative horizon, not a claim that the client is synchronized.
export const CANDLE_CLOCK_GRACE_MS = 3_000;

export function candleClockTimestamp(now: number): string {
  return new Date(now - CANDLE_CLOCK_GRACE_MS).toISOString();
}
