"use client";

import { ErrorBlock, SideBadge, SkeletonRows, Surface } from "@/components/primitives";
import { errorMessage } from "@/lib/api";
import { fmtCompactQuantity, fmtPrice, fmtQuantity, fmtTime } from "@/lib/format";
import { useDisplayedTrades } from "./symbol-trades";
import { memo } from "react";

export const SymbolTradeTape = memo(function SymbolTradeTape() {
  const tradesQuery = useDisplayedTrades();
  const trades = tradesQuery.data?.data ?? [];
  return (
    <Surface className="lg:flex lg:min-h-56 lg:flex-1 lg:flex-col">
      <h2 className="text-[17px] font-bold tracking-[-0.02em] text-app-gray-900">
        최근 체결
      </h2>
      {tradesQuery.isLoading ? (
        <SkeletonRows rows={3} />
      ) : tradesQuery.isError && trades.length === 0 ? (
        <ErrorBlock message={errorMessage(tradesQuery.error)} onRetry={() => void tradesQuery.refetch()} />
      ) : trades.length === 0 ? (
        <p className="mt-2 text-[13px] text-app-gray-400">아직 체결이 없어요. 첫 거래의 주인이 되어보세요.</p>
      ) : (
        <div className="mt-2 divide-y divide-app-gray-100 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {trades.slice(0, 12).map((trade) => (
            <div
              key={`${trade.sequence}-${trade.timestamp}`}
              className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 py-2"
            >
              <SideBadge side={trade.side} />
              <span className="numeric min-w-0 truncate text-[13px] font-semibold text-app-gray-900">
                {fmtPrice(trade.price)}
              </span>
              <span
                title={`${fmtQuantity(trade.quantity)}주`}
                className="numeric text-right text-[13px] text-app-gray-700"
              >
                {fmtCompactQuantity(trade.quantity)}주
              </span>
              <span className="numeric w-16 text-right text-[11px] text-app-gray-400">{fmtTime(trade.timestamp)}</span>
            </div>
          ))}
        </div>
      )}
    </Surface>
  );
});
