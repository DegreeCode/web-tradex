"use client";

import { useEffect, useRef, useState } from "react";
import { AreaSeries, type IChartApi, type ISeriesApi, LastPriceAnimationMode, type Time } from "lightweight-charts";
import { findChartPoint } from "@/lib/chart-updates";
import type { LineChartProps, LightweightVolumePoint, LightweightLinePoint } from "./points";
import { EMPTY_ORDER_LINES } from "./colors";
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
import { updateLineSeries, updateVolumeSeries } from "./series-updates";

const EMPTY_VOLUME: LightweightVolumePoint[] = [];

export function LightweightLineChart({
  data,
  height,
  color,
  valueLabel,
  valueFormatter,
  pricePrecision,
  volume = EMPTY_VOLUME,
  emptyMessage,
  ariaLabel,
  holding,
  orders = EMPTY_ORDER_LINES,
  curvePrice,
}: LineChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area", Time> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram", Time> | null>(null);
  const previousRef = useRef<LightweightLinePoint[]>([]);
  const previousVolumeRef = useRef<LightweightVolumePoint[]>([]);
  const colorRef = useRef(color);
  const pricePrecisionRef = useRef(pricePrecision);
  const [hoveredTime, setHoveredTime] = useState<number | null>(null);
  // Plot width excludes the price scale, so the legend never covers its labels.
  const [plotWidth, setPlotWidth] = useState(0);
  const hasData = data.length >= 2;

  const latest = data[data.length - 1];

  useEffect(() => {
    colorRef.current = color;
  }, [color]);
  useEffect(() => {
    pricePrecisionRef.current = pricePrecision;
  }, [pricePrecision]);

  useEffect(() => {
    if (!hasData) return;
    const container = containerRef.current;
    if (!container) return;
    const { chart, series, volumeSeries, dispose } = mountChart(
      container,
      height,
      (created) => created.addSeries(AreaSeries, {
        ...areaColors(colorRef.current),
        lineWidth: 2,
        lastPriceAnimation: LastPriceAnimationMode.OnDataUpdate,
        ...(pricePrecisionRef.current === undefined
          ? {}
          : { priceFormat: priceFormat(pricePrecisionRef.current) }),
      }),
      (time, param, primary) => {
        const point = param.seriesData.get(primary);
        setHoveredTime(time !== null && point && "value" in point ? time : null);
      },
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
      previousVolumeRef.current = [];
    };
  }, [hasData, height]);
  useChartTheme(chartRef, hasData, height);
  useChartPriceScale(seriesRef, hasData, height);
  useHoldingPriceLine(seriesRef, hasData, height, holding?.showAverageCost !== false ? holding?.averagePrice : undefined);
  useOrderPriceLines(seriesRef, hasData, height, orders);
  useCurvePriceLine(seriesRef, hasData, height, curvePrice);

  useEffect(() => {
    seriesRef.current?.applyOptions(areaColors(color));
  }, [color, hasData, height]);
  useEffect(() => {
    if (pricePrecision !== undefined) seriesRef.current?.applyOptions({ priceFormat: priceFormat(pricePrecision) });
  }, [pricePrecision, hasData, height]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    updateLineSeries(series, previousRef.current, data);
    previousRef.current = data;
    if (volumeSeriesRef.current) updateVolumeSeries(volumeSeriesRef.current, previousVolumeRef.current, volume);
    previousVolumeRef.current = volume;
  }, [data, height, volume]);

  const active = findChartPoint(data, hoveredTime) ?? latest;
  if (data.length < 2) {
    return <EmptyChart height={height} emptyMessage={emptyMessage} holding={holding} />;
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-xl"
      style={{ height, touchAction: "pan-y" }}
      role="img"
      aria-label={`${ariaLabel}. ${valueLabel} ${rawDecimal(active.valueText, active.value, valueFormatter)}${chartHoldingDescription(holding)}${chartOrdersDescription(orders)}${chartCurvePriceDescription(curvePrice)}`}
    >
      <div
        className="pointer-events-none absolute top-2 left-2.5 z-10 text-[10px] leading-4 sm:text-[11px]"
        style={plotWidth > 0 ? { maxWidth: plotWidth - 16 } : undefined}
      >
        <p className="numeric truncate font-bold" style={{ color }}>
          {valueLabel} {rawDecimal(active.valueText, active.value, valueFormatter)}
        </p>
        <ChartHoldingLegend holding={holding} />
        <ChartOrderLegend orders={orders} />
      </div>
    </div>
  );
}
