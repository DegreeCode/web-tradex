"use client";

import { useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  type IChartApi,
  type LogicalRange,
  type ISeriesApi,
  LastPriceAnimationMode,
  type Time,
} from "lightweight-charts";
import { fmtCompactQuantity, fmtPrice } from "@/lib/format";
import { formatChartTime } from "@/lib/chart-time";
import { findChartPoint } from "@/lib/chart-updates";
import type { PrimarySeries, CandleChartProps, LightweightCandlePoint } from "./points";
import { UP_COLOR, DOWN_COLOR, EMPTY_ORDER_LINES } from "./colors";
import { useHoldingPriceLine, useOrderPriceLines, useCurvePriceLine } from "./price-lines";
import {
  ChartOrderLegend,
  chartOrdersDescription,
  chartCurvePriceDescription,
  ChartHoldingLegend,
  chartHoldingDescription,
  EmptyChart,
} from "./legends";
import { useChartPriceScale, useChartTheme, priceFormat, rawDecimal, areaColors, mountChart } from "./chart-instance";
import { updateCandleSeries } from "./series-updates";

export function LightweightCandleChart({
  data,
  interval,
  height,
  seriesType = "candle",
  pricePrecision,
  emptyMessage,
  ariaLabel,
  onLoadOlder,
  hasOlder,
  loadingOlder,
  holding,
  orders = EMPTY_ORDER_LINES,
  curvePrice,
}: CandleChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<PrimarySeries | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram", Time> | null>(null);
  const previousRef = useRef<LightweightCandlePoint[]>([]);
  const pricePrecisionRef = useRef(pricePrecision);
  const [hoveredTime, setHoveredTime] = useState<number | null>(null);
  // Plot width excludes the price scale, so the legend never covers its labels.
  const [plotWidth, setPlotWidth] = useState(0);
  const hasData = data.length > 0;

  const latest = data[data.length - 1];
  // The line view follows the direction of the whole loaded period.
  const lineColor = latest && latest.close < data[0].open ? DOWN_COLOR : UP_COLOR;
  const lineColorRef = useRef(lineColor);

  useEffect(() => {
    pricePrecisionRef.current = pricePrecision;
  }, [pricePrecision]);
  useEffect(() => {
    lineColorRef.current = lineColor;
  }, [lineColor]);

  useEffect(() => {
    if (!hasData) return;
    const container = containerRef.current;
    if (!container) return;
    const { chart, series, volumeSeries, dispose } = mountChart<PrimarySeries>(
      container,
      height,
      (created) => seriesType === "line"
        ? created.addSeries(AreaSeries, {
            ...areaColors(lineColorRef.current),
            lineWidth: 2,
            lastPriceAnimation: LastPriceAnimationMode.OnDataUpdate,
            priceFormat: priceFormat(pricePrecisionRef.current),
          })
        : created.addSeries(CandlestickSeries, {
            upColor: UP_COLOR,
            downColor: DOWN_COLOR,
            borderUpColor: UP_COLOR,
            borderDownColor: DOWN_COLOR,
            wickUpColor: UP_COLOR,
            wickDownColor: DOWN_COLOR,
            priceFormat: priceFormat(pricePrecisionRef.current),
          }),
      (time) => setHoveredTime(time),
      setPlotWidth,
    );
    chartRef.current = chart;
    seriesRef.current = series;
    volumeSeriesRef.current = volumeSeries;
    return () => {
      dispose();
      chartRef.current = null;
      seriesRef.current = null;
      volumeSeriesRef.current = null;
      previousRef.current = [];
    };
  }, [hasData, height, seriesType]);
  useEffect(() => {
    chartRef.current?.applyOptions({
      localization: { timeFormatter: (time: Time) => formatChartTime(time, interval) },
    });
  }, [hasData, height, interval, seriesType]);
  useChartTheme(chartRef, hasData, height, seriesType);
  useChartPriceScale(seriesRef, hasData, height, seriesType);
  useHoldingPriceLine(seriesRef, hasData, height, holding?.showAverageCost !== false ? holding?.averagePrice : undefined, seriesType);
  useOrderPriceLines(seriesRef, hasData, height, orders, seriesType);
  useCurvePriceLine(seriesRef, hasData, height, curvePrice, seriesType);

  useEffect(() => {
    if (pricePrecision !== undefined) seriesRef.current?.applyOptions({ priceFormat: priceFormat(pricePrecision) });
  }, [pricePrecision, hasData, height, seriesType]);
  useEffect(() => {
    if (seriesType === "line") {
      (seriesRef.current as ISeriesApi<"Area", Time> | null)?.applyOptions(areaColors(lineColor));
    }
  }, [lineColor, hasData, height, seriesType]);

  useEffect(() => {
    const series = seriesRef.current;
    const volume = volumeSeriesRef.current;
    if (!series || !volume) return;
    updateCandleSeries(series, volume, previousRef.current, data);
    previousRef.current = data;
  }, [data, height, seriesType]);

  const loadOlderRef = useRef(onLoadOlder);
  useEffect(() => { loadOlderRef.current = onLoadOlder; }, [onLoadOlder]);
  const canLoadOlder = Boolean(onLoadOlder);
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series || !hasOlder || loadingOlder || !canLoadOlder) return;
    const timeScale = chart.timeScale();
    let previousFrom = timeScale.getVisibleLogicalRange()?.from;
    let requested = false;
    const onRangeChange = (range: LogicalRange | null) => {
      if (!range) return;
      const movingEarlier = previousFrom !== undefined && range.from < previousFrom;
      previousFrom = range.from;
      // Wait for scrolling toward history, not the chart's initial layout.
      if (!movingEarlier || requested) return;
      const bars = series.barsInLogicalRange(range);
      if (bars && bars.barsBefore < 15) {
        requested = true;
        loadOlderRef.current?.();
      }
    };
    timeScale.subscribeVisibleLogicalRangeChange(onRangeChange);
    return () => timeScale.unsubscribeVisibleLogicalRangeChange(onRangeChange);
  }, [hasData, height, seriesType, hasOlder, loadingOlder, canLoadOlder]);

  const active = findChartPoint(data, hoveredTime) ?? latest;
  if (data.length === 0 || !active) {
    return <EmptyChart height={height} emptyMessage={emptyMessage} holding={holding} />;
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-xl"
      style={{ height, touchAction: "pan-y" }}
      role="img"
      aria-label={`${ariaLabel}. 종가 ${rawDecimal(active.closeText, active.close, fmtPrice)}${chartHoldingDescription(holding)}${chartOrdersDescription(orders)}${chartCurvePriceDescription(curvePrice)}`}
    >
      {loadingOlder ? (
        <span role="status" className="pointer-events-none absolute bottom-8 left-3 z-10 rounded-md bg-card/90 px-2 py-1 text-[11px] text-app-gray-500">
          이전 캔들 불러오는 중
        </span>
      ) : null}
      <div
        className="pointer-events-none absolute top-2 left-2.5 z-10 text-[10px] leading-4 sm:text-[11px]"
        style={plotWidth > 0 ? { maxWidth: plotWidth - 16 } : undefined}
      >
        <div className="numeric grid grid-cols-2 gap-x-2 font-medium text-app-gray-900 sm:flex sm:flex-wrap sm:font-semibold">
          <span className="truncate"><span className="text-app-gray-500">시</span> {rawDecimal(active.openText, active.open, fmtPrice)}</span>
          <span className="truncate"><span className="text-app-gray-500">고</span> {rawDecimal(active.highText, active.high, fmtPrice)}</span>
          <span className="truncate"><span className="text-app-gray-500">저</span> {rawDecimal(active.lowText, active.low, fmtPrice)}</span>
          <span className="truncate"><span className="text-app-gray-500">종</span> {rawDecimal(active.closeText, active.close, fmtPrice)}</span>
          <span className="max-sm:hidden"><span className="text-app-gray-500">거</span> {fmtCompactQuantity(active.volume || active.volumeValue)}</span>
        </div>
        <ChartHoldingLegend holding={holding} />
        <ChartOrderLegend orders={orders} />
      </div>
    </div>
  );
}
