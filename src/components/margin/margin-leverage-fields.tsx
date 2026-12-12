"use client";

import { fmtCredit } from "@/lib/format";
import type { MarginCreateModel } from "./use-margin-create-form";

export function MarginLeverageFields({ form }: { form: MarginCreateModel }) {
  const {
    eligibility, eligibilityPending, side, collateral, setLeverage, leverageBounds,
    resolvedLeverage, collateralError, leverageError, estimatedNotional, estimatedBorrow,
  } = form;
  return (
    <>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="margin-leverage" className="text-[13px] font-semibold text-app-gray-500">레버리지</label>
          <span className="numeric text-[22px] font-bold text-app-gray-900">
            {resolvedLeverage ? `${resolvedLeverage}x` : "—"}
          </span>
        </div>
        {leverageBounds ? (
          <>
            <input
              id="margin-leverage"
              type="range"
              min={leverageBounds.min}
              max={leverageBounds.max}
              step={1}
              value={Math.round(Number(resolvedLeverage) * 10)}
              disabled={leverageBounds.min === leverageBounds.max}
              onChange={(e) => setLeverage((Number(e.target.value) / 10).toFixed(1))}
              aria-valuetext={`${resolvedLeverage}배`}
              className={`mt-2 h-2 w-full cursor-pointer ${side === "LONG" ? "accent-app-red" : "accent-app-blue"}`}
            />
            <div className="numeric mt-1 flex justify-between text-[11px] text-app-gray-400">
              <span>{(leverageBounds.min / 10).toFixed(1)}x</span>
              <span>최대 {(leverageBounds.max / 10).toFixed(1)}x</span>
            </div>
          </>
        ) : (
          <div className="mt-1.5 rounded-lg bg-app-gray-100 p-2.5 text-[12px] text-app-gray-500">
            {eligibilityPending ? "마진 거래 자격을 확인하고 있어요." : eligibility ? `지금은 ${side === "LONG" ? "롱" : "숏"} 레버리지를 쓸 수 없어요.` : "마진 거래 자격을 확인한 뒤 배율을 고를 수 있어요."}
          </div>
        )}
        {resolvedLeverage && leverageError ? (
          <p className="mt-1 text-[12px] font-medium text-app-red">{leverageError}</p>
        ) : null}
      </div>

      {collateral && resolvedLeverage && !collateralError && !leverageError ? (
        <div className="space-y-1.5 rounded-xl bg-app-gray-50 p-3 text-[13px]">
          <div className="flex items-center justify-between gap-3 text-app-gray-500">
            <span>포지션 규모</span>
            <span className="numeric break-all font-bold text-app-gray-900">
              {fmtCredit(estimatedNotional ?? "0", 4)} Credit
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 text-app-gray-500">
            <span>{side === "LONG" ? "빌리는 Credit" : "빌리는 주식 가치"}</span>
            <span className="numeric break-all font-bold text-app-gray-900">
              {fmtCredit(estimatedBorrow ?? "0", 4)} Credit
            </span>
          </div>
        </div>
      ) : null}
    </>
  );
}
