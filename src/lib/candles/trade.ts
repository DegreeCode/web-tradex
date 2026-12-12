import type { PublicTrade, Candle, CandleInterval } from "../types";
import { parseTime, candleBucketTimestamp } from "./buckets";
import type { CandlePage } from "./page";
import {
  isMaterializedData,
  advanceMaterializedData,
  rememberMaterializedData,
  flatCandle,
  materializeCandlePage,
  replaceCandlePageData,
} from "./window";
import { compareDecimal, addDecimal } from "../format";

export type BufferedCandleTrade = PublicTrade & { candleTradeCount?: number };

type TradeOrder = Pick<PublicTrade, "timestamp" | "sequence"> & { aggregate?: boolean };

export type OrderedCandle = Candle & { tradeOrder?: { first?: TradeOrder; last: TradeOrder; latestTimestamp?: string } };

/** REST accepts nanoseconds; Date.parse alone loses ordering within a millisecond. */
export function compareTradeTimestamps(left: string, right: string): number {
  const millis = parseTime(left) - parseTime(right);
  if (millis) return millis;
  const fraction = (value: string) => (value.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0").slice(0, 9);
  return fraction(left).localeCompare(fraction(right));
}

export function compareTradeOrder(left: TradeOrder, right: TradeOrder): number {
  // The backend uses first/last(price, sequence), not timestamp ordering.
  // Guest ticker counts reset daily, so their approximate observations use time.
  return left.aggregate || right.aggregate
    ? compareTradeTimestamps(left.timestamp, right.timestamp) || left.sequence - right.sequence
    : left.sequence - right.sequence || compareTradeTimestamps(left.timestamp, right.timestamp);
}

export function orderOf(trade: PublicTrade, aggregate = false): TradeOrder {
  return { timestamp: trade.timestamp, sequence: trade.sequence, ...(aggregate ? { aggregate: true } : {}) };
}

/** Only validated, descending windows reach this lookup. */
function findBucket(rows: Candle[], timestamp: number): number {
  let low = 0;
  let high = rows.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const time = parseTime(rows[middle].timestamp);
    if (time === timestamp) return middle;
    if (time > timestamp) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

/**
 * `count` lets one entry stand for several trades (a guest's polled ticker delta).
 * The REST limit stays in the call signature; materialized pages use the total
 * bucket cap so clock ticks and trades retain the same contiguous window.
 */
export function applyTradeToCandlePage(
  page: CandlePage,
  interval: CandleInterval,
  _limit: number,
  trade: PublicTrade,
  count?: number,
): { status: "updated" | "recovery"; data?: Candle[] } {
  return reduceTrade(page, interval, trade, count, false);
}

/** A snapshot publishes once. After the first copy, only this batch owns the
 * pending window, so subsequent trades can replace its rows in place. */
export function applySnapshotTrades(page: CandlePage, interval: CandleInterval, trades: PublicTrade[]) {
  let next = page;
  for (const trade of trades) {
    const applied = reduceTrade(next, interval, trade, undefined, next.data !== page.data);
    if (!applied.data) return { next, needsRecovery: true };
    if (applied.data !== next.data) next = replaceCandlePageData(next, applied.data);
  }
  return { next, needsRecovery: false };
}

/** Reconciliation owns the unpublished live array. Cache-owned row objects stay immutable. */
export function replayBufferedTrade(page: CandlePage, interval: CandleInterval, trade: BufferedCandleTrade): CandlePage {
  const applied = reduceTrade(page, interval, trade, trade.candleTradeCount, true);
  if (!applied.data) throw new Error("Candle snapshot could not replay a buffered trade");
  return replaceCandlePageData(page, applied.data);
}

function reduceTrade(
  page: CandlePage,
  interval: CandleInterval,
  trade: PublicTrade,
  count: number | undefined,
  ownsWindow: boolean,
): { status: "updated" | "recovery"; data?: Candle[] } {
  const tradeCount = count ?? 1;
  const order = orderOf(trade, count !== undefined);
  if (page.syncedThrough && compareTradeTimestamps(trade.timestamp, page.syncedThrough) < 0) {
    return { status: "updated", data: page.data };
  }
  const timestamp = candleBucketTimestamp(trade.timestamp, interval);
  if (!timestamp || !trade.price || !trade.quantity || !trade.credit) return { status: "recovery" };
  const contiguous = isMaterializedData(page.data, interval);
  const tradeTime = parseTime(timestamp);
  // Older pages are immutable REST history. A delayed live trade cannot change
  // them, and forcing a refetch here would discard the user's scrollback.
  const oldestWindow = page.data.at(-1)?.timestamp;
  if (page.history?.length && oldestWindow && tradeTime < parseTime(oldestWindow)) {
    return { status: "updated", data: page.data };
  }
  const latestTime = contiguous ? parseTime(page.data[0].timestamp) : page.data.reduce((latest, candle) => {
    const value = parseTime(candle.timestamp);
    return Number.isFinite(value) && value > latest ? value : latest;
  }, Number.NEGATIVE_INFINITY);
  // A trade in a new bucket only needs the missing tail plus its real candle.
  // The rest of the immutable window can retain its objects and timestamps.
  if (contiguous && tradeTime > latestTime) {
    const data = advanceMaterializedData(page.data, interval, timestamp);
    data[0] = {
      symbol: trade.symbol, interval, timestamp,
      open: trade.price, high: trade.price, low: trade.price, close: trade.price,
      volume_shares: trade.quantity, volume_credit: trade.credit, trade_count: tradeCount,
      tradeOrder: { first: order, last: order, latestTimestamp: trade.timestamp },
    } as OrderedCandle;
    return { status: "updated", data };
  }
  const rows: OrderedCandle[] = page.data;
  const existingIndex = contiguous
    ? (tradeTime === latestTime ? 0 : findBucket(rows, tradeTime))
    : rows.findIndex(candle => candleBucketTimestamp(candle.timestamp, interval) === timestamp);
  if (existingIndex < 0 && Number.isFinite(latestTime) && tradeTime < latestTime) return { status: "recovery" };
  if (
    existingIndex >= 0 &&
    !rows[existingIndex].synthetic &&
    Number.isFinite(latestTime) &&
    tradeTime < latestTime &&
    !rows[existingIndex].tradeOrder &&
    !page.syncedThrough &&
    rows.some((candle) => !candle.synthetic && parseTime(candle.timestamp) > tradeTime)
  ) {
    return { status: "recovery" };
  }

  const data = ownsWindow && contiguous ? rows : rows.slice();
  if (existingIndex >= 0) {
    const existing = data[existingIndex];
    data[existingIndex] = existing.synthetic
      ? {
          ...existing,
          open: trade.price,
          high: trade.price,
          low: trade.price,
          close: trade.price,
          volume_shares: trade.quantity,
          volume_credit: trade.credit,
          trade_count: tradeCount,
          synthetic: false,
          tradeOrder: { first: order, last: order, latestTimestamp: trade.timestamp },
        }
      : {
          ...existing,
          high: compareDecimal(existing.high, trade.price) >= 0 ? existing.high : trade.price,
          low: compareDecimal(existing.low, trade.price) <= 0 ? existing.low : trade.price,
          open: existing.tradeOrder?.first && compareTradeOrder(order, existing.tradeOrder.first) < 0
            ? trade.price : existing.open,
          close: !existing.tradeOrder || compareTradeOrder(order, existing.tradeOrder.last) > 0
            ? trade.price : existing.close,
          tradeOrder: {
            latestTimestamp: existing.tradeOrder?.latestTimestamp &&
              compareTradeTimestamps(existing.tradeOrder.latestTimestamp, trade.timestamp) > 0
              ? existing.tradeOrder.latestTimestamp : trade.timestamp,
            first: existing.tradeOrder?.first && compareTradeOrder(order, existing.tradeOrder.first) < 0
              ? order : existing.tradeOrder?.first,
            last: !existing.tradeOrder || compareTradeOrder(order, existing.tradeOrder.last) > 0
              ? order : existing.tradeOrder.last,
          },
          volume_shares: addDecimal(existing.volume_shares, trade.quantity),
          volume_credit: addDecimal(existing.volume_credit, trade.credit),
          trade_count: existing.trade_count + tradeCount,
        };
  } else {
    data.push({
      symbol: trade.symbol,
      interval,
      timestamp,
      open: trade.price,
      high: trade.price,
      low: trade.price,
      close: trade.price,
      volume_shares: trade.quantity,
      volume_credit: trade.credit,
      trade_count: tradeCount,
      tradeOrder: { first: order, last: order, latestTimestamp: trade.timestamp },
    });
  }
  if (contiguous && existingIndex >= 0) {
    // Only synthetic successors inherit this close. A newer real candle starts
    // a separate price chain and must never be touched by this correction.
    for (let index = existingIndex - 1; index >= 0 && data[index].synthetic; index -= 1) {
      data[index] = flatCandle(data[existingIndex], interval, data[index].timestamp);
    }
    return { status: "updated", data: rememberMaterializedData(data, interval) };
  }
  // Historical synthetic replacements also correct following dots; sparse or
  // unordered inputs likewise take the full normalization path.
  return { status: "updated", data: materializeCandlePage({ ...page, data }, interval).data };
}
