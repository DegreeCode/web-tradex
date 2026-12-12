import type { OrderSide } from "./orders";

export interface MarketSymbol {
  icon_url?: string | null;
  symbol: string;
  manager_user_id?: string;
  name: string;
  description: string;
  tags: string[];
  state: InstrumentState;
  total_supply: string;
  circulating_supply: string;
  locked_supply: string;
  /** Current curve bounds from the public symbol metadata contract. */
  curve_floor_price?: string | null;
  curve_ceiling_price?: string | null;
  listing_sequence: number;
  listed_at: string;
  updated_at: string;
  halt_reason: string | null;
  halted_at: string | null;
  halted_until: string | null;
  version: string;
}

export interface Ticker {
  symbol: string;
  last_price: string;
  curve_spot_price: string;
  market_value: string;
  holder_count: number;
  open: string;
  high: string;
  low: string;
  volume_shares: string;
  volume_credit: string;
  change_ppm: number;
  trade_count: number;
  window_start: string;
}

/** Server-supported ranking keys for GET /market/tickers. */
export type TickerSort = "alphabetical" | "recent" | "popular" | "market_value" | "volume" | "gainers" | "losers";

/** View model composed from the separate symbol metadata and ticker contracts. */
export interface Instrument extends MarketSymbol, Ticker {}

export type InstrumentState = "TRADING" | "HALTED" | "DELIST_PENDING" | "DELISTED";

export interface MarketState {
  state: "RUNNING" | "GLOBAL_HALTED";
  reason: string | null;
  halted_at: string | null;
  halted_until: string | null;
  changed_at: string;
}

export interface PublicTrade {
  symbol: string;
  side: OrderSide;
  price: string;
  quantity: string;
  credit: string;
  fee: string;
  timestamp: string;
  sequence: number;
}

export interface Candle {
  symbol: string;
  interval: string;
  timestamp: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume_shares: string;
  volume_credit: string;
  trade_count: number;
  /** Client-generated no-trade gap filler; never sent by the API. */
  synthetic?: boolean;
}

export type CandleInterval = "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d" | "1w" | "1M" | "1y" | "1s";

export interface Disclosure {
  disclosure_id: string;
  type: string;
  symbol: string;
  occurred_at: string;
  payload: Record<string, unknown>;
}
