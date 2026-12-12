import type { ISeriesApi } from "lightweight-charts";
import { canIncrementallyUpdate, candleLinePoint, candleVolumePoint } from "@/lib/chart-updates";
import type { LightweightCandlePoint, LightweightVolumePoint, LightweightLinePoint } from "./points";

type AreaSeries = Pick<ISeriesApi<"Area">, "seriesType" | "setData" | "update">;
type CandleSeries = Pick<ISeriesApi<"Candlestick">, "seriesType" | "setData" | "update">;
type VolumeSeries = Pick<ISeriesApi<"Histogram">, "setData" | "update">;

function isArea(series: AreaSeries | CandleSeries): series is AreaSeries {
  return series.seriesType() === "Area";
}

// The chart owns its bar objects. Only project rows it needs to receive.
function lineBar({ time, value }: LightweightLinePoint) {
  return { time, value };
}

function candleBar({ time, open, high, low, close }: LightweightCandlePoint) {
  return { time, open, high, low, close };
}

function volumeBar({ time, value, color }: LightweightVolumePoint) {
  return { time, value, color };
}

function syncRows<T extends { time: number }>(
  previous: T[],
  next: T[],
  reset: () => void,
  update: (point: T, old: T | undefined, historical: boolean) => void,
) {
  if (previous === next) return;
  if (!canIncrementallyUpdate(previous, next)) {
    reset();
    return;
  }
  for (let i = 0; i < next.length; i++) {
    // Immutable points are shared across ticks, even with long paged history.
    if (previous[i] !== next[i]) update(next[i], previous[i], i < previous.length - 1);
  }
}

function updateVolume(series: VolumeSeries, point: LightweightVolumePoint, old: LightweightVolumePoint | undefined, historical: boolean) {
  if (!old || point.value !== old.value || point.color !== old.color) {
    series.update(volumeBar(point), historical);
  }
}

// Candle prices and volumes share timestamps. Check the history once and
// derive both bars from each changed row, including historical corrections.
export function updateCandleSeries(
  series: AreaSeries | CandleSeries,
  volume: VolumeSeries,
  previous: LightweightCandlePoint[],
  next: LightweightCandlePoint[],
) {
  syncRows(previous, next, () => {
    if (isArea(series)) series.setData(next.map(point => lineBar(candleLinePoint(point))));
    else series.setData(next.map(candleBar));
    volume.setData(next.map(point => volumeBar(candleVolumePoint(point))));
  }, (point, old, historical) => {
    if (isArea(series)) {
      if (old?.close !== point.close) series.update(lineBar(candleLinePoint(point)), historical);
    } else if (!old || point.open !== old.open || point.high !== old.high || point.low !== old.low || point.close !== old.close) {
      series.update(candleBar(point), historical);
    }
    updateVolume(volume, candleVolumePoint(point), old && candleVolumePoint(old), historical);
  });
}

export function updateLineSeries(series: AreaSeries, previous: LightweightLinePoint[], next: LightweightLinePoint[]) {
  syncRows(previous, next, () => series.setData(next.map(lineBar)), (point, old, historical) => {
    if (old?.value !== point.value) series.update(lineBar(point), historical);
  });
}

export function updateVolumeSeries(series: VolumeSeries, previous: LightweightVolumePoint[], next: LightweightVolumePoint[]) {
  syncRows(previous, next, () => series.setData(next.map(volumeBar)), (point, old, historical) => {
    updateVolume(series, point, old, historical);
  });
}
