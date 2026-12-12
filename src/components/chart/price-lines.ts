"use client";

import { useEffect, useRef } from "react";
import { type IPriceLine, LineStyle } from "lightweight-charts";
import type { ChartOrderLine } from "@/lib/chart-orders";
import type { PrimarySeries, ChartSeriesType } from "./points";
import { UP_COLOR, DOWN_COLOR, HOLDING_COLOR, CURVE_PRICE_COLOR } from "./colors";

export function useCurvePriceLine(
  seriesRef: React.RefObject<PrimarySeries | null>,
  hasData: boolean,
  height: number,
  curvePrice: string | undefined,
  seriesType?: ChartSeriesType,
) {
  const lineRef = useRef<{
    series: PrimarySeries;
    line: IPriceLine;
  } | null>(null);
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) {
      lineRef.current = null;
      return;
    }
    // A chart recreation discards the previous series and its price lines.
    const previous = lineRef.current?.series === series ? lineRef.current : null;
    const price = Number(curvePrice);
    if (curvePrice === undefined || !Number.isFinite(price) || price <= 0) {
      if (previous) series.removePriceLine(previous.line);
      lineRef.current = null;
      return;
    }
    const options = {
      price,
      color: CURVE_PRICE_COLOR,
      lineWidth: 1 as const,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: "현재가",
    };
    if (previous) previous.line.applyOptions(options);
    else lineRef.current = { series, line: series.createPriceLine(options) };
  }, [seriesRef, hasData, height, curvePrice, seriesType]);
}

export function useHoldingPriceLine(
  seriesRef: React.RefObject<PrimarySeries | null>,
  hasData: boolean,
  height: number,
  averagePrice: string | undefined,
  seriesType?: ChartSeriesType,
) {
  const lineRef = useRef<{
    series: PrimarySeries;
    line: IPriceLine;
  } | null>(null);
  useEffect(() => {
    const series = seriesRef.current;
    const previous = lineRef.current;
    lineRef.current = null;
    if (!series) return;
    if (previous?.series === series) series.removePriceLine(previous.line);
    const price = Number(averagePrice);
    if (averagePrice === undefined || !Number.isFinite(price)) return;
    const line = series.createPriceLine({
      price,
      color: HOLDING_COLOR,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
    });
    // Chart teardown removes its lines; a recreated chart owns a new series.
    lineRef.current = { series, line };
  }, [seriesRef, hasData, height, averagePrice, seriesType]);
}

export function useOrderPriceLines(
  seriesRef: React.RefObject<PrimarySeries | null>,
  hasData: boolean,
  height: number,
  orders: ChartOrderLine[],
  seriesType?: ChartSeriesType,
) {
  const linesRef = useRef<{
    series: PrimarySeries;
    lines: Map<string, IPriceLine>;
  } | null>(null);
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) {
      linesRef.current = null;
      return;
    }
    // A chart recreation discards the previous series and its price lines.
    const lines = linesRef.current?.series === series ? linesRef.current.lines : new Map<string, IPriceLine>();
    const activeIds = new Set(orders.map((order) => order.id));
    for (const [id, line] of lines) {
      if (activeIds.has(id)) continue;
      series.removePriceLine(line);
      lines.delete(id);
    }
    for (const order of orders) {
      const options = {
        price: Number(order.price),
        color: order.side === "BUY" ? UP_COLOR : DOWN_COLOR,
        lineWidth: 1 as const,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: order.label,
      };
      const line = lines.get(order.id);
      if (line) line.applyOptions(options);
      else lines.set(order.id, series.createPriceLine(options));
    }
    linesRef.current = { series, lines };
  }, [seriesRef, hasData, height, orders, seriesType]);
}
