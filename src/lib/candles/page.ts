import type { Page, Candle } from "../types";
import { parseTime } from "./buckets";

export interface CandlePage extends Page<Candle> {
  /**
   * Older candles kept after the live window filled. The newest window stays
   * bounded so live updates and gap filling stay cheap, while history can grow
   * without a cap as the user pages further back.
   */
  history?: Candle[];
  historyLoaded?: boolean;
  /** Exclusive REST trade timestamp boundary, used to avoid delayed WS duplicates. */
  syncedThrough?: string;
}

/** Newer observations win overlaps; gap fillers never replace real trades. */
export function accumulateCandles(byTime: Map<number, Candle>, candles: Candle[]): void {
  for (const candle of candles) {
    const time = parseTime(candle.timestamp);
    const previous = byTime.get(time);
    if (!candle.synthetic || !previous || previous.synthetic) byTime.set(time, candle);
  }
}

function strictlyDescending(rows: Candle[]): boolean {
  let previous = Infinity;
  for (const row of rows) {
    const time = parseTime(row.timestamp);
    if (!(time < previous)) return false;
    previous = time;
  }
  return true;
}

export function mergeCandles(older: Candle[], newer: Candle[]): Candle[] {
  if (strictlyDescending(older) && strictlyDescending(newer)) {
    const result: Candle[] = [];
    let i = 0;
    let j = 0;
    while (i < older.length && j < newer.length) {
      const left = parseTime(older[i].timestamp);
      const right = parseTime(newer[j].timestamp);
      if (left > right) result.push(older[i++]);
      else if (right > left) result.push(newer[j++]);
      else {
        result.push(newer[j].synthetic && !older[i].synthetic ? older[i] : newer[j]);
        i++;
        j++;
      }
    }
    return result.concat(older.slice(i), newer.slice(j));
  }
  const byTime = new Map<number, Candle>();
  accumulateCandles(byTime, older);
  accumulateCandles(byTime, newer);
  return [...byTime].sort(([left], [right]) => right - left).map(([, candle]) => candle);
}

export function appendCandleHistory(current: CandlePage, older: Page<Candle>): CandlePage {
  return { ...current, data: mergeCandles(older.data, current.data), page: older.page, historyLoaded: true };
}
