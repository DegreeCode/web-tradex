"use client";

import type { MarginPosition } from "@/lib/margin";
import { MarginSideBadge } from "./margin-status-chip";

export const outlineStyle = "min-h-10 rounded-xl border border-app-gray-200 px-3 py-2 text-[13px] font-semibold text-app-gray-700 hover:bg-app-gray-50 disabled:opacity-50 pressable";

export function PositionHeading({ position }: { position: MarginPosition }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="min-w-0 break-all text-[14px] font-bold text-app-gray-900">{position.symbol}</span>
      <MarginSideBadge side={position.side} />
      <span className="numeric text-[12px] font-semibold text-app-gray-500">{position.leverage}x</span>
      <span className="text-[11px] text-app-gray-400">포지션 {position.position_id.slice(-8)}</span>
    </div>
  );
}
