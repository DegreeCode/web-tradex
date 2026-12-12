"use client";

import { Suspense, useMemo } from "react";
import type { ChartSeriesType } from "./chart/points";
import { EmptyChart } from "./chart/legends";
import { LoadingBlock } from "./primitives";
import { decimalPrecision } from "@/lib/format";
import { buildCandleChartData } from "@/lib/chart-updates";
import type { ChartHolding } from "@/lib/chart-holding";
import type { ChartOrderLine } from "@/lib/chart-orders";
import type { Candle, CandleInterval } from "@/lib/types";
import { preloadable } from "./preloadable";

const { Component: LightweightCandleChart, preload: preloadCandleChart } = preloadable(
  () => import("./chart/candle-chart").then(module => module.LightweightCandleChart),
);
export { preloadCandleChart };

export function CandleChart({
  candles,
  interval,
  seriesType,
  height = 300,
  onLoadOlder,
  hasOlder,
  loadingOlder,
  holding,
  orders,
  curvePrice,
}: {
  candles: Candle[];
  interval?: CandleInterval;
  seriesType?: ChartSeriesType;
  height?: number;
  onLoadOlder?: () => void;
  hasOlder?: boolean;
  loadingOlder?: boolean;
  holding?: ChartHolding;
  orders?: ChartOrderLine[];
  curvePrice?: string;
}) {
  const { data, pricePrecision: candlePrecision } = useMemo(() => buildCandleChartData(candles), [candles]);
  if (!data.length) return <EmptyChart height={height} emptyMessage="캔들 데이터가 아직 없어요" holding={holding} />;
  const pricePrecision = Math.max(candlePrecision, decimalPrecision(curvePrice),
    ...(orders ?? []).map(order => decimalPrecision(order.price)));

  return (
    <Suspense fallback={<LoadingBlock className="h-[300px] rounded-xl bg-app-gray-50 py-0" />}>
      <LightweightCandleChart
        data={data}
        interval={interval}
        height={height}
        seriesType={seriesType}
        pricePrecision={pricePrecision}
        emptyMessage="캔들 데이터가 아직 없어요"
        ariaLabel={seriesType === "line" ? "가격 라인 차트" : "가격 캔들 차트"}
        onLoadOlder={onLoadOlder}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        holding={holding}
        orders={orders}
        curvePrice={curvePrice}
      />
    </Suspense>
  );
}
