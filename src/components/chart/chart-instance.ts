"use client";

import { useEffect } from "react";
import {
  ColorType,
  CrosshairMode,
  createChart,
  HistogramSeries,
  type IChartApi,
  type IPaneApi,
  type ISeriesApi,
  PriceScaleMode,
  type MouseEventParams,
  type Time,
} from "lightweight-charts";
import { useTheme } from "next-themes";
import { formatChartTickMark, formatChartTime } from "@/lib/chart-time";
import { calculateVolumePaneHeight, setVolumePaneRatio, useChartSettings } from "@/lib/chart-settings";
import type { PrimarySeries, ChartSeriesType } from "./points";

const CHART_THEMES = {
  light: { grid: "#f2f4f6", text: "#8b95a1", crosshair: "#c9ced4", crosshairLabel: "#4b5563" },
  dark: { grid: "#262a31", text: "#858e99", crosshair: "#5d6570", crosshairLabel: "#3e444d" },
};
const DEFAULT_PRICE_PRECISION = 8;
const VOLUME_PRECISION = 8;

export function priceFormat(precision: number | undefined) {
  const safePrecision = Math.max(
    0,
    Math.min(DEFAULT_PRICE_PRECISION, Math.round(precision ?? DEFAULT_PRICE_PRECISION)),
  );
  const minMove = 10 ** -safePrecision;
  // Drop trailing zeros so a high-precision symbol does not widen the price
  // scale with labels like "1320.00000000".
  return {
    type: "custom" as const,
    minMove,
    base: 10 ** safePrecision,
    formatter: (price: number) => {
      const text = price.toFixed(safePrecision);
      return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
    },
  };
}

export function rawDecimal(value: string | undefined, fallback: number, formatter: (value: number) => string): string {
  if (value && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) return value.trim();
  return formatter(fallback);
}

export function areaColors(color: string) {
  return { lineColor: color, topColor: `${color}28`, bottomColor: `${color}00` };
}

function chartThemeOptions(resolvedTheme: string | undefined) {
  const theme = resolvedTheme === "dark" ? CHART_THEMES.dark : CHART_THEMES.light;
  return {
    layout: { textColor: theme.text },
    grid: { vertLines: { color: theme.grid }, horzLines: { color: theme.grid } },
    crosshair: {
      vertLine: { color: theme.crosshair, labelBackgroundColor: theme.crosshairLabel },
      horzLine: { color: theme.crosshair, labelBackgroundColor: theme.crosshairLabel },
    },
  };
}

export function useChartTheme(
  chartRef: React.RefObject<IChartApi | null>,
  hasData: boolean,
  height: number,
  seriesType?: ChartSeriesType,
) {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    chartRef.current?.applyOptions(chartThemeOptions(resolvedTheme));
  }, [chartRef, hasData, height, resolvedTheme, seriesType]);
}

export function useChartPriceScale(
  seriesRef: React.RefObject<PrimarySeries | null>,
  hasData: boolean,
  height: number,
  seriesType?: ChartSeriesType,
) {
  const logarithmic = useChartSettings()?.logarithmic ?? false;
  useEffect(() => {
    // Apply only to the price series so the volume pane keeps its linear scale.
    seriesRef.current?.priceScale().applyOptions({
      mode: logarithmic ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  }, [seriesRef, hasData, height, logarithmic, seriesType]);
}

function chartOptions(height: number) {
  return {
    width: 320,
    height,
    layout: {
      background: { type: ColorType.Solid, color: "transparent" },
      textColor: CHART_THEMES.light.text,
    },
    grid: {
      vertLines: { color: CHART_THEMES.light.grid },
      horzLines: { color: CHART_THEMES.light.grid },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: CHART_THEMES.light.crosshair, width: 1 as const, style: 2, labelBackgroundColor: CHART_THEMES.light.crosshairLabel },
      horzLine: { color: CHART_THEMES.light.crosshair, width: 1 as const, style: 2, labelBackgroundColor: CHART_THEMES.light.crosshairLabel },
    },
    rightPriceScale: {
      borderVisible: false,
      scaleMargins: { top: 0.2, bottom: 0.12 },
    },
    timeScale: {
      borderVisible: false,
      tickMarkFormatter: formatChartTickMark,
      timeVisible: true,
      secondsVisible: true,
      rightOffset: 2,
      barSpacing: 8,
    },
    localization: { timeFormatter: formatChartTime },
    // Horizontal chart gestures remain active on touch while pan-y lets the
    // surrounding page keep its normal vertical scroll behavior on mobile.
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: {
      mouseWheel: true,
      pinch: true,
      axisPressedMouseMove: { time: true, price: true },
      axisDoubleClickReset: true,
    },
  };
}

function setupVolumePaneResizeSync(
  volumePane: IPaneApi<Time> | null | undefined,
  height: number,
): () => void {
  if (!volumePane) return () => {};
  volumePane.setHeight(calculateVolumePaneHeight(height));
  let lastRecordedHeight = volumePane.getHeight();
  const saveHeight = () => {
    const currentHeight = volumePane.getHeight();
    if (currentHeight > 0 && currentHeight !== lastRecordedHeight) {
      lastRecordedHeight = currentHeight;
      setVolumePaneRatio(currentHeight / height);
    }
  };
  // A newly added pane has no DOM element until the first chart draw.
  // Read its public height API when a mouse/touch resize gesture ends.
  window.addEventListener("pointerup", saveHeight);
  return () => {
    saveHeight();
    window.removeEventListener("pointerup", saveHeight);
  };
}

interface MountedChart<S extends PrimarySeries> {
  chart: IChartApi;
  series: S;
  volumeSeries: ISeriesApi<"Histogram", Time>;
  dispose: () => void;
}

/**
 * Creates a chart with a primary series and a volume pane, sized to its
 * container. The volume pane exists even while its data is empty, so a live
 * trade never recreates or resets the chart.
 */
export function mountChart<S extends PrimarySeries>(
  container: HTMLElement,
  height: number,
  addPrimary: (chart: IChartApi) => S,
  onHover: (time: number | null, param: MouseEventParams<Time>, series: S) => void,
  onPlotWidth: (width: number) => void,
): MountedChart<S> {
  const chart = createChart(container, chartOptions(height));
  const series = addPrimary(chart);
  const volumeSeries = chart.addSeries(HistogramSeries, {
    priceFormat: { type: "volume", precision: VOLUME_PRECISION, minMove: 10 ** -VOLUME_PRECISION },
  }, 1);
  const cleanupVolumeSync = setupVolumePaneResizeSync(chart.panes()[1], height);
  const crosshairHandler = (param: MouseEventParams<Time>) => {
    const time = param.time;
    onHover(param.point && typeof time === "number" ? time : null, param, series);
  };
  chart.subscribeCrosshairMove(crosshairHandler);
  chart.timeScale().subscribeSizeChange(onPlotWidth);
  const resize = (width: number) => chart.applyOptions({ width: Math.max(1, Math.floor(width)), height });
  resize(container.getBoundingClientRect().width || 320);
  const resizeObserver = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width;
    if (width) resize(width);
  });
  resizeObserver.observe(container);
  return {
    chart,
    series,
    volumeSeries,
    dispose: () => {
      cleanupVolumeSync();
      chart.unsubscribeCrosshairMove(crosshairHandler);
      chart.timeScale().unsubscribeSizeChange(onPlotWidth);
      resizeObserver.disconnect();
      chart.remove();
    },
  };
}
