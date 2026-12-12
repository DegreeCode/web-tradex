"use client";

import { AlertCircle, AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { Surface } from "@/components/primitives";
import { ScopeNotice } from "@/components/session-access";
import { MarginSimulationPreview } from "./margin-simulation-preview";
import { useMarginSymbolOptions } from "./margin-symbol-options";
import { useMarginCreateForm, type MarginCreateProps } from "./use-margin-create-form";
import { memo } from "react";
import { MarginEntryFields } from "./margin-entry-fields";
import { MarginLeverageFields } from "./margin-leverage-fields";
import { MarginEntryPolicy } from "./margin-entry-policy";

export function MarginCreateForm(props: MarginCreateProps) {
  const options = useMarginSymbolOptions();
  return <MarginCreateFields {...props} {...options} />;
}

const MarginCreateFields = memo(function MarginCreateFields(props: MarginCreateProps & ReturnType<typeof useMarginSymbolOptions>) {
  const form = useMarginCreateForm(props, props);
  const {
    eligibility, eligibilityPending, side, setCollateral, isEligibleToOpen, sideLabel,
    createMutation, retry, isGlobalHalted, marginAccess, payload, referencePrice, canSubmit,
    handleSubmit, blockedReason,
  } = form;
  return (
    <Surface className="min-w-0 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-bold tracking-[-0.02em] text-app-gray-900">
          새 포지션 열기
        </h2>
        {eligibility ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
              isEligibleToOpen ? "bg-app-green-light text-app-green" : "bg-app-red-light text-app-red"
            }`}
          >
            {isEligibleToOpen ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
            {sideLabel} {isEligibleToOpen ? "개설 가능" : "개설 제한"}
          </span>
        ) : eligibilityPending ? (
          <span className="text-[12px] text-app-gray-400">자격 확인 중…</span>
        ) : null}
      </div>
      {eligibility ? (
        <p className="numeric mt-1 text-[12px] text-app-gray-500">
          유효 거래일 {eligibility.valid_trading_days}일 · 청산 누적 {eligibility.strikes}회 · 최대 롱{" "}
          {eligibility.max_long_leverage}x / 숏 {eligibility.max_short_leverage}x
        </p>
      ) : null}

      {isGlobalHalted ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-app-red-light p-3 text-[13px] text-app-red">
          <AlertCircle className="size-4 shrink-0" />
          <span>전체 시장이 일시 정지되어 신규 포지션을 열 수 없어요.</span>
        </div>
      ) : null}
      {blockedReason ? (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-app-red-light p-3 text-[13px] text-app-red">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{blockedReason}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-5">
        <MarginEntryFields form={form} />
        <MarginLeverageFields form={form} />

        <MarginSimulationPreview
          path="/api/v1/margin/positions/simulation"
          payload={payload}
          referencePrice={referencePrice}
          onApplyMaxCollateral={setCollateral}
        />

        <MarginEntryPolicy form={form} />

        <div className="space-y-2">
          {marginAccess.allowed ? null : <ScopeNotice reason={marginAccess.reason} />}
          {retry.hasPayload && createMutation.isError ? (
            <p role="status" className="text-[12px] text-app-gray-500">처리 결과를 확인하지 못했어요. 다시 누르면 처음 요청과 같은 내용으로 재시도해요. 입력을 바꾸면 새 요청으로 처리해요.</p>
          ) : null}
          <button
            type="submit"
            disabled={!canSubmit}
            className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[16px] font-bold text-white hover:opacity-90 disabled:opacity-40 pressable ${
              side === "LONG" ? "bg-app-red" : "bg-app-blue"
            }`}
          >
            {createMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {side === "LONG" ? "롱 포지션 열기" : "숏 포지션 열기"}
          </button>
          <p className="text-center text-[11px] text-app-gray-400">
            마진 거래는 담보를 잃을 수 있고, 위험 비율이 유지 기준 이하로 떨어지면 강제청산될 수 있어요.
          </p>
        </div>
      </form>
    </Surface>
  );
});
