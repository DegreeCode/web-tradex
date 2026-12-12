import type { ISeriesApi, Time, UTCTimestamp } from "lightweight-charts";
import type { ChartHolding } from "@/lib/chart-holding";
import type { ChartOrderLine } from "@/lib/chart-orders";
import type { CandleInterval } from "@/lib/types";

export type PrimarySeries = ISeriesApi<"Candlestick", Time> | ISeriesApi<"Area", Time>;

export interface LightweightLinePoint {
  time: UTCTimestamp;
  value: number;
  timestamp: string;
  valueText?: string;
}

export interface LightweightCandlePoint {
  time: UTCTimestamp;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: string;
  volumeValue: number;
  tradeCount: number;
  openText?: string;
  highText?: string;
  lowText?: string;
  closeText?: string;
  synthetic?: boolean;
}

export interface LightweightVolumePoint {
  time: UTCTimestamp;
  value: number;
  color?: string;
}

export interface LineChartProps {
  data: LightweightLinePoint[];
  height: number;
  color: string;
  valueLabel: string;
  valueFormatter: (value: number) => string;
  pricePrecision?: number;
  volume?: LightweightVolumePoint[];
  emptyMessage: string;
  ariaLabel: string;
  holding?: ChartHolding;
  orders?: ChartOrderLine[];
  curvePrice?: string;
}

export type ChartSeriesType = "candle" | "line";

export interface CandleChartProps {
  data: LightweightCandlePoint[];
  interval?: CandleInterval;
  height: number;
  seriesType?: ChartSeriesType;
  pricePrecision?: number;
  emptyMessage: string;
  ariaLabel: string;
  onLoadOlder?: () => void;
  hasOlder?: boolean;
  loadingOlder?: boolean;
  holding?: ChartHolding;
  orders?: ChartOrderLine[];
  curvePrice?: string;
}
