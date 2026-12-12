"use client";

import { useMemo } from "react";
import { ChartSettingsButton } from "@/components/chart-settings-button";
import { CANDLE_INTERVAL_LABELS, pickCandleInterval, resolveCandleIntervals } from "@/lib/candle-intervals";
import { updateChartSettings, useChartSettings } from "@/lib/chart-settings";
import { useExchangeInfo } from "@/lib/exchange-info";
import type { CandleInterval } from "@/lib/types";

export const DEFAULT_CANDLE_INTERVAL: CandleInterval = "1h";

export function IntervalPicker({
  intervals,
  interval,
  onChange,
  children,
  settings,
}: {
  intervals: readonly CandleInterval[];
  interval: CandleInterval | undefined;
  onChange: (interval: CandleInterval) => void;
  children?: React.ReactNode;
  settings?: React.ReactNode;
}) {
  return (
    <div role="group" aria-label="차트 기간" className="mt-3 flex items-center gap-1">
      {intervals.length > 0 ? (
        <div className="flex min-w-0 gap-1 overflow-x-auto">
          {intervals.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onChange(option)}
              aria-pressed={interval === option}
              className="min-h-8 shrink-0 rounded-lg px-2.5 text-[12px] font-semibold text-app-gray-500 hover:bg-app-gray-100 aria-pressed:bg-app-gray-900 aria-pressed:text-app-gray-50"
            >
              {CANDLE_INTERVAL_LABELS[option]}
            </button>
          ))}
        </div>
      ) : null}
      {children}
      {settings}
    </div>
  );
}

// Chart-mode icons drawn in the chart's own colors: a falling (blue) and a
// rising (red) candle, or the line in the color the line view is drawn with.
export function CandleModeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4">
      <path d="M3 3v16a2 2 0 0 0 2 2h16" stroke="currentColor" />
      <g stroke="var(--app-blue)">
        <path d="M9 5v4" />
        <rect width="4" height="6" x="7" y="9" rx="1" />
        <path d="M9 15v2" />
      </g>
      <g stroke="var(--app-red)">
        <path d="M17 3v2" />
        <rect width="4" height="8" x="15" y="5" rx="1" />
        <path d="M17 13v3" />
      </g>
    </svg>
  );
}

export function LineModeIcon({ rising }: { rising: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4">
      <path d="M3 3v16a2 2 0 0 0 2 2h16" stroke="currentColor" />
      <path d="m19 9-5 5-4-4-3 3" stroke={rising ? "var(--app-red)" : "var(--app-blue)"} />
    </svg>
  );
}

export function useSymbolChartControls() {
  const chartSettings = useChartSettings();
  const exchangeQuery = useExchangeInfo(false, { allowGuest: true });
  const intervals = useMemo(() => resolveCandleIntervals(exchangeQuery.data), [exchangeQuery.data]);
  const interval = pickCandleInterval(chartSettings?.candleInterval, intervals, DEFAULT_CANDLE_INTERVAL);
  // A failed attempt exposes the fallback immediately, even while the shared
  // query retries. Cached settings remain usable during background refetches.
  const exchangeInfoReady = exchangeQuery.data !== undefined || exchangeQuery.isFetched || exchangeQuery.failureCount > 0;
  const updateInterval = (next: CandleInterval) => updateChartSettings({ candleInterval: next });
  const intervalHydrated = chartSettings !== null;
  const candlesEnabled = intervalHydrated && exchangeInfoReady && interval !== undefined;
  const chartSeriesType = chartSettings?.seriesType ?? "candle";
  const showCurvePrice = chartSettings?.showCurvePrice ?? true;
  const showAverageCost = chartSettings?.showAverageCost ?? true;
  const showOrders = chartSettings?.showOrders ?? true;
  const settingsButton = (
    <ChartSettingsButton
      showCurvePrice={showCurvePrice}
      onShowCurvePriceChange={(show) => updateChartSettings({ showCurvePrice: show })}
      showAverageCost={showAverageCost}
      onShowAverageCostChange={(show) => updateChartSettings({ showAverageCost: show })}
      showOrders={showOrders}
      onShowOrdersChange={(show) => updateChartSettings({ showOrders: show })}
      logarithmic={chartSettings?.logarithmic ?? false}
      onLogarithmicChange={(enabled) => updateChartSettings({ logarithmic: enabled })}
      disabled={!intervalHydrated}
    />
  );
  return {
    interval, intervals, intervalHydrated, exchangeInfoReady, candlesEnabled, chartSeriesType,
    showCurvePrice, showAverageCost, showOrders, updateInterval, settingsButton,
  };
}
