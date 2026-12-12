"use client";

import { Segmented } from "@/components/segmented";
import { OrderInput, TriggerPolicyFields } from "@/components/trigger-controls";
import { fmtPrice, isDecimalInput } from "@/lib/format";
import type { OrderFormModel } from "./use-order-form";

export function TriggerFields({ form }: { form: OrderFormModel }) {
  const {
    side, condition, setCondition, targetPrice, setTargetPrice, expiresAt, setExpiresAt, trailing,
    setTrailing, trailingPercent, setTrailingPercent, triggerPolicy, setTriggerPolicy, bracket,
    setBracket, takeProfit, setTakeProfit, stopLoss, setStopLoss, setSlippageMode, fieldId, spot,
  } = form;
  return (
    <div className="space-y-3 rounded-xl bg-app-gray-50 p-3">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={trailing} onChange={(e) => { setTrailing(e.target.checked); if (e.target.checked) setSlippageMode("SLIPPAGE"); }} />가격을 따라가는 추적 주문</label>
      {trailing ? <><OrderInput label="추적 거리 (%)" value={trailingPercent} onChange={setTrailingPercent} placeholder="0.0001~99.9999" /><p className="text-xs text-app-gray-500">{side === "SELL" ? "최고가에서 지정 비율만큼 내려가면 매도해요." : "최저가에서 지정 비율만큼 올라가면 매수해요."}</p></> : <>
      <Segmented<"GTE" | "LTE">
        value={condition}
        onChange={setCondition}
        options={[
          { value: "LTE", label: "이하로 내려가면" },
          { value: "GTE", label: "이상으로 오르면" },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-3 py-2.5">
        <label htmlFor={`${fieldId}-target`} className="text-[13px] font-semibold text-app-gray-500">목표 가격</label>
        <div className="flex min-w-0 max-w-full items-baseline gap-1">
          <input
            id={`${fieldId}-target`}
            value={targetPrice}
            onChange={(event) => {
              const next = event.target.value;
              if (next === "" || isDecimalInput(next, 8)) setTargetPrice(next);
            }}
            inputMode="decimal"
            placeholder={fmtPrice(spot)}
            className="numeric w-32 min-w-0 bg-transparent text-right text-[16px] font-bold text-app-gray-900 outline-none placeholder:text-app-gray-300"
          />
          <span className="text-[12px] font-semibold text-app-gray-400">Credit</span>
        </div>
      </div>
      </>}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-3 py-2.5">
        <label htmlFor={`${fieldId}-expiry`} className="text-[13px] font-semibold text-app-gray-500">만료 (선택)</label>
        <input
          id={`${fieldId}-expiry`}
          type="datetime-local"
          value={expiresAt}
          onChange={(event) => setExpiresAt(event.target.value)}
          className="numeric min-w-0 max-w-full bg-transparent text-right text-base md:text-[13px] text-app-gray-900 outline-none"
        />
      </div>
      <TriggerPolicyFields value={triggerPolicy} onChange={setTriggerPolicy} />
      {side === "BUY" ? <div className="space-y-2 border-t border-app-gray-200 pt-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={bracket} onChange={(e) => setBracket(e.target.checked)} />매수 후 익절·손절 함께 등록 (Bracket)</label>{bracket ? <><OrderInput label="체결 후 익절가 (Credit)" value={takeProfit} onChange={setTakeProfit} /><OrderInput label="체결 후 손절가 (Credit)" value={stopLoss} onChange={setStopLoss} /><p className="text-xs text-app-gray-500">매수 체결마다 고정 가격의 OCO가 생성돼요. 위의 부분 체결·재시도·슬리피지 정책을 적용해요. 매수만 취소하면 생성된 익절·손절은 유지돼요.</p></> : null}</div> : null}
    </div>
  );
}
