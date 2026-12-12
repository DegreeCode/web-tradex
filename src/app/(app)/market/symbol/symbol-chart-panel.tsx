"use client";

import { useEffect, useMemo } from "react";
import { CandleChart } from "@/components/candle-chart";
import { cn } from "cn";
import { CeilingBadge } from "@/components/instrument-list";
import { PriceChart } from "@/components/price-chart";
import { PriceFlash } from "@/components/price-flash";
import { ChangeIndicator, ErrorBlock, LoadingBlock, Surface } from "@/components/primitives";
import { errorMessage } from "@/lib/api";
import { buildChartHolding } from "@/lib/chart-holding";
import { buildChartOrderLines } from "@/lib/chart-orders";
import { updateChartSettings } from "@/lib/chart-settings";
import { changePercent, fmtPrice, isPositiveDecimal, toNumber } from "@/lib/format";
import { useCandles } from "@/lib/hooks/candles";
import { useDisplayedTrades } from "./symbol-trades";
import { useOrders } from "@/lib/hooks/orders";
import { hasDistinctLastTrade, isAtCurveCeiling } from "@/lib/instruments";
import type { Instrument, Position } from "@/lib/types";
import {
  IntervalPicker,
  CandleModeIcon,
  LineModeIcon,
  DEFAULT_CANDLE_INTERVAL,
  type useSymbolChartControls,
} from "./symbol-chart-controls";

export function SymbolChartPanel({ instrument, controls, accountId, position, authenticated }: {
  instrument: Instrument;
  controls: ReturnType<typeof useSymbolChartControls>;
  accountId: string;
  position?: Position;
  authenticated: boolean;
}) {
  const canonicalSymbol = instrument.symbol;
  const { interval, intervals, intervalHydrated, exchangeInfoReady, candlesEnabled, chartSeriesType,
    showCurvePrice, showAverageCost, showOrders, updateInterval, settingsButton } = controls;
  const ordersEnabled = authenticated && Boolean(accountId) && showOrders;
  const ordersQuery = useOrders(50, ordersEnabled, {
    account_id: accountId || undefined,
    status: "PENDING,ACTIVATED",
  });
  // The list is account-wide, so this symbol's lines may sit past the first
  // page; load every page so no open order is missing from the chart.
  const { hasNextPage, isFetching, isError: ordersFailed, fetchNextPage } = ordersQuery;
  useEffect(() => {
    if (ordersEnabled && hasNextPage && !isFetching && !ordersFailed) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [ordersEnabled, hasNextPage, isFetching, ordersFailed, fetchNextPage]);
  const chartOrders = useMemo(
    () => ordersEnabled
      ? buildChartOrderLines(ordersQuery.data?.pages.flatMap((page) => page.data) ?? [], accountId, canonicalSymbol ?? "")
      : [],
    [ordersEnabled, ordersQuery.data, accountId, canonicalSymbol],
  );
  const tradesQuery = useDisplayedTrades();
  const candlesQuery = useCandles(canonicalSymbol, interval ?? DEFAULT_CANDLE_INTERVAL, 200, candlesEnabled);
  const curvePrice = showCurvePrice && isPositiveDecimal(instrument.curve_spot_price) && toNumber(instrument.curve_spot_price) > 0
    ? instrument.curve_spot_price : undefined;
  const holding = useMemo(
    () => authenticated ? buildChartHolding(position, instrument.curve_spot_price) : undefined,
    [authenticated, position, instrument.curve_spot_price],
  );
  const chartHolding = holding ? { ...holding, showAverageCost } : undefined;
  const trades = tradesQuery.data?.data ?? [];
  const candles = interval === undefined ? [] : candlesQuery.candles;
  const hasCandles = candles.length > 0;
  // The previous interval stays visible during a fetch. Its crosshair
  // should still format timestamps at the granularity of the visible bars.
  const switchingInterval = hasCandles && candlesQuery.isPlaceholderData;
  const displayedInterval = switchingInterval
    ? intervals.find(option => option === candles[0].interval)
    : interval;
  // Candle pages are newest-first, including the appended history window.
  const periodRising = !hasCandles ||
    Number(candles[0].close) >= Number(candles[candles.length - 1].open);
  const newest = trades[0];
  const oldest = trades[trades.length - 1];
  const windowChange = trades.length >= 2 ? changePercent(oldest.price, newest.price) : null;
  const change = Number.isFinite(instrument.change_ppm)
    ? instrument.change_ppm / 10_000
    : windowChange;
  // Hidden (not removed) until there is a trade that differs from the spot
  // price, so the chart below never jumps.
  const showLastTrade = hasDistinctLastTrade(instrument);

  return (
    <Surface>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-2">
          <span className="numeric min-w-0 break-all text-[clamp(1.5rem,6vw,1.875rem)] leading-tight font-extrabold tracking-[-0.02em] text-app-gray-900">
            <PriceFlash price={instrument.curve_spot_price} resetKey={instrument.symbol}>
              {fmtPrice(instrument.curve_spot_price)}
            </PriceFlash>
          </span>
          <span className="text-[13px] font-semibold text-app-gray-500">Credit</span>
          {isAtCurveCeiling(instrument) ? <CeilingBadge className="px-1.5 text-[11px]" /> : null}
        </div>
        <div className="min-w-0 max-w-full break-all text-right">
          <ChangeIndicator value={change} />
          <p
            aria-hidden={!showLastTrade}
            className={cn("mt-0.5 text-[12px] text-app-gray-400", !showLastTrade && "invisible")}
          >
            최근 체결 {showLastTrade ? fmtPrice(instrument.last_price) : "-"}
          </p>
        </div>
      </div>

      <IntervalPicker intervals={intervals} interval={interval} onChange={updateInterval} settings={settingsButton}>
        <button
          type="button"
          disabled={!hasCandles}
          onClick={() => updateChartSettings({ seriesType: chartSeriesType === "candle" ? "line" : "candle" })}
          aria-label={chartSeriesType === "candle" ? "라인 차트로 보기" : "캔들 차트로 보기"}
          title={chartSeriesType === "candle" ? "라인 차트로 보기" : "캔들 차트로 보기"}
          className="flex min-h-8 shrink-0 items-center rounded-lg px-2 text-app-gray-500 enabled:hover:bg-app-gray-100 disabled:opacity-40"
        >
          {chartSeriesType === "candle" ? <CandleModeIcon /> : <LineModeIcon rising={periodRising} />}
        </button>
      </IntervalPicker>

      <div className="relative mt-2">
        {!intervalHydrated || !exchangeInfoReady ? (
          <LoadingBlock className="h-[300px] rounded-xl bg-app-gray-50 py-0" />
        ) : interval !== undefined && candlesQuery.isError && !hasCandles ? (
          <ErrorBlock message={errorMessage(candlesQuery.error)} onRetry={() => void candlesQuery.refetch()} />
        ) : interval !== undefined && !hasCandles && candlesQuery.isPending ? (
          <LoadingBlock className="h-[300px] rounded-xl bg-app-gray-50 py-0" />
        ) : hasCandles ? (
          <CandleChart
            candles={candles}
            interval={displayedInterval}
            seriesType={chartSeriesType}
            onLoadOlder={candlesQuery.loadOlder}
            hasOlder={candlesQuery.hasOlder && !candlesQuery.olderError}
            loadingOlder={candlesQuery.isLoadingOlder}
            holding={chartHolding}
            orders={chartOrders}
            curvePrice={curvePrice}
          />
        ) : (
          <PriceChart trades={trades} holding={chartHolding} orders={chartOrders} curvePrice={curvePrice} />
        )}
        {switchingInterval ? (
          <span role="status" className="pointer-events-none absolute bottom-8 left-3 z-10 rounded-md bg-card/90 px-2 py-1 text-[11px] text-app-gray-500">
            선택한 기간의 캔들을 불러오는 중
          </span>
        ) : null}
        {ordersEnabled && ordersQuery.isError ? (
          <div role="alert" className="mt-2 flex items-center justify-between gap-3 text-[12px] text-app-gray-500">
            <span>예약 주문을 불러오지 못했어요. {errorMessage(ordersQuery.error)}</span>
            <button type="button" onClick={() => void ordersQuery.refetch()} className="shrink-0 font-semibold text-app-blue">
              다시 시도
            </button>
          </div>
        ) : null}
        {candlesQuery.olderError ? (
          <div role="alert" className="mt-2 flex items-center justify-between gap-3 text-[12px] text-app-gray-500">
            <span>이전 캔들을 불러오지 못했어요. {errorMessage(candlesQuery.olderError)}</span>
            <button
              type="button"
              onClick={candlesQuery.loadOlder}
              className="shrink-0 font-semibold text-app-blue"
            >
              다시 시도
            </button>
          </div>
        ) : null}
      </div>

    </Surface>
  );
}
