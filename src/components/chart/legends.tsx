import { fmtPrice, fmtSigned } from "@/lib/format";
import type { ChartHolding } from "@/lib/chart-holding";
import type { ChartOrderLine } from "@/lib/chart-orders";
import { UP_COLOR, DOWN_COLOR, HOLDING_COLOR } from "./colors";

export function ChartOrderLegend({ orders }: { orders: ChartOrderLine[] }) {
  if (orders.length === 0) return null;
  const buys = orders.filter((order) => order.side === "BUY").length;
  const sells = orders.length - buys;
  return (
    <div className="numeric mt-0.5 flex flex-wrap gap-x-2 font-semibold">
      {buys > 0 ? <span style={{ color: UP_COLOR }}>예약 매수 {buys}건</span> : null}
      {sells > 0 ? <span style={{ color: DOWN_COLOR }}>예약 매도 {sells}건</span> : null}
    </div>
  );
}

export function chartOrdersDescription(orders: ChartOrderLine[]): string {
  return orders.map((order) => `. ${order.label} ${fmtPrice(order.price)}`).join("");
}

export function chartCurvePriceDescription(curvePrice?: string): string {
  return curvePrice === undefined ? "" : `. 현재가 ${fmtPrice(curvePrice)}`;
}

export function ChartHoldingLegend({ holding }: { holding?: ChartHolding }) {
  if (!holding || holding.showAverageCost === false) return null;
  const percent = holding.returnPercent;
  return (
    <div className="numeric mt-0.5 flex flex-wrap gap-x-2 font-semibold">
      <span style={{ color: HOLDING_COLOR }}>평단가 {fmtPrice(holding.averagePrice)}</span>
      <span className="text-app-gray-500">
        평가수익률{" "}
        <span style={{ color: percent === null || percent === 0 ? undefined : percent > 0 ? UP_COLOR : DOWN_COLOR }}>
          {percent === null ? "—" : `${fmtSigned(percent, 2)}%`}
        </span>
      </span>
    </div>
  );
}

export function chartHoldingDescription(holding?: ChartHolding): string {
  if (!holding || holding.showAverageCost === false) return "";
  const percent = holding.returnPercent;
  return `. 평단가 ${fmtPrice(holding.averagePrice)}. 평가수익률 ${percent === null ? "없음" : `${fmtSigned(percent, 2)}%`}`;
}

export function EmptyChart({ height, emptyMessage, holding }: {
  height: number;
  emptyMessage: string;
  holding?: ChartHolding;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-xl bg-app-gray-50 text-[13px] text-app-gray-400"
      style={{ height }}
    >
      <p>{emptyMessage}</p>
      <ChartHoldingLegend holding={holding} />
    </div>
  );
}
