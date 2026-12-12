import type { MarketState, PublicTrade, Instrument } from "../types";
import type { SymbolMetadataCache } from "../symbol-metadata";

export const MARKET_STATE_CACHE_KEY = "tradex:market-state:v1";

export const GLOBAL_EVENT_KEY = "__GLOBAL__";

/** Symbols are stored with the `.M` suffix; links and events may omit it. */
export function canonicalSymbol(symbol: string | undefined): string | undefined {
  const base = symbol?.trim().toUpperCase().replace(/\.M$/, "");
  return base && /^[A-Z]{1,8}$/.test(base) ? `${base}.M` : undefined;
}

export function isMarketState(value: unknown): value is MarketState {
  const state = (value as { state?: unknown } | null)?.state;
  return state === "RUNNING" || state === "GLOBAL_HALTED";
}

export function readMarketStateCache(): MarketState | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(MARKET_STATE_CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    return isMarketState(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function writeMarketStateCache(state: MarketState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MARKET_STATE_CACHE_KEY, JSON.stringify(state));
  } catch {
    // The in-memory query still serves this tab.
  }
}

// Public trades carry a per-symbol sequence, while Ticker has no sequence or
// as-of field. Keep the newest accepted trade price as a small detail-view
// overlay so a slower ticker frame cannot visibly roll the last execution back.
export const tradePriceOverlays = new Map<string, { sequence: number; price: string }>();

export function updateTradePriceOverlay(symbol: string, trade: PublicTrade): void {
  if (!Number.isSafeInteger(trade.sequence) || typeof trade.price !== "string" || !trade.price) return;
  const previous = tradePriceOverlays.get(symbol);
  if (previous && trade.sequence <= previous.sequence) return;
  tradePriceOverlays.set(symbol, { sequence: trade.sequence, price: trade.price });
}

export function clearTradePriceOverlay(symbol?: string): void {
  if (symbol === undefined) tradePriceOverlays.clear();
  else tradePriceOverlays.delete(symbol);
}

export function applyTradePriceOverlay(instrument: Instrument): Instrument {
  const overlay = tradePriceOverlays.get(instrument.symbol);
  return overlay ? { ...instrument, last_price: overlay.price } : instrument;
}

// ---------------------------------------------------------------------------
// Trading state: events may arrive out of order over REST, WS and
// notifications, so each symbol keeps a watermark of the newest event applied.
// ---------------------------------------------------------------------------
export const lastTradingEventTimestamps = new Map<string, number>();

export function clearDeletedSymbolState(symbol: string): void {
  clearTradePriceOverlay(symbol);
  lastTradingEventTimestamps.delete(symbol);
}

/** Raises a symbol's (or the market's) event watermark; it never moves back. */
export function noteTradingEventTime(key: string, time: number): void {
  if (!Number.isFinite(time)) return;
  const current = lastTradingEventTimestamps.get(key);
  if (current === undefined || time > current) lastTradingEventTimestamps.set(key, time);
}

export function noteMarketStateTime(state: MarketState): void {
  if (state.changed_at) noteTradingEventTime(GLOBAL_EVENT_KEY, Date.parse(state.changed_at));
}

/** Records every cached symbol's last change, e.g. after another tab synced. */
export function noteSymbolMetadataTimes(cache: SymbolMetadataCache): void {
  for (const symbol of cache.symbols) {
    noteTradingEventTime(symbol.symbol, Date.parse(symbol.updated_at || symbol.halted_at || "0"));
  }
}
