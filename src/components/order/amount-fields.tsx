"use client";

import { ArrowLeftRight } from "lucide-react";
import { fmtCredit, fmtPrice, fmtQuantity, isDecimalInput } from "@/lib/format";
import type { OrderFormModel } from "./use-order-form";

export function AmountFields({ form }: { form: OrderFormModel }) {
  const {
    side, amountMode, setAmountMode, setAmount, setQuantity, linkedPercent, setLinkedPercent,
    fieldId, effectiveAmountMode, availableCredit, availableQuantity, balanceReady, balanceError,
    spot, applyPercent, inputValue,
  } = form;
  return (
    <div>
      {/* Fixed to the toggle's height so switching to sell (no toggle) keeps the form still. */}
      <div className="flex min-h-8 items-center justify-between gap-3">
        <label htmlFor={`${fieldId}-amount`} className="text-[14px] font-semibold text-app-gray-500">
          {effectiveAmountMode === "CREDIT" ? "주문 금액" : "주문 수량"}
        </label>
        {side === "BUY" ? (
          <button
            type="button"
            onClick={() => {
              setAmountMode(amountMode === "CREDIT" ? "QUANTITY" : "CREDIT");
              setLinkedPercent(null);
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-semibold text-app-blue hover:bg-app-blue-light"
          >
            <ArrowLeftRight aria-hidden="true" className="size-3.5" />
            {amountMode === "CREDIT" ? "수량으로 입력" : "금액으로 입력"}
          </button>
        ) : null}
      </div>
      <div className="mt-1 flex items-baseline gap-1 border-b-2 border-app-gray-200 pb-1.5 focus-within:border-app-blue">
        <input
          id={`${fieldId}-amount`}
          value={inputValue}
          onChange={(event) => {
            const next = event.target.value;
            if (effectiveAmountMode === "CREDIT") {
              if (next === "" || isDecimalInput(next, 16)) {
                setAmount(next);
                setLinkedPercent(null);
              }
            } else if (next === "" || isDecimalInput(next, 8)) {
              setQuantity(next);
              setLinkedPercent(null);
            }
          }}
          inputMode="decimal"
          placeholder="0"
          className="numeric w-full min-w-0 bg-transparent text-right text-[26px] font-bold text-app-gray-900 outline-none placeholder:text-app-gray-300"
        />
        <span className="shrink-0 text-[14px] font-semibold text-app-gray-400">
          {effectiveAmountMode === "CREDIT" ? "Credit" : "주"}
        </span>
      </div>
      <div role="group" aria-label="잔고 비율로 입력" className="mt-2.5 grid grid-cols-4 gap-1.5">
        {[10, 25, 50, 100].map((percent) => (
          <button
            key={percent}
            type="button"
            onClick={() => applyPercent(percent)}
            disabled={!balanceReady || Boolean(balanceError)}
            aria-pressed={linkedPercent === percent}
            className="min-h-9 rounded-lg bg-app-gray-100 text-[12px] font-semibold text-app-gray-600 hover:bg-app-gray-200 aria-pressed:bg-app-blue-light aria-pressed:text-app-blue-dark disabled:opacity-40"
          >
            {percent === 100 ? "최대" : `${percent}%`}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px]">
        <p className={linkedPercent !== null ? "numeric min-w-0 text-app-blue" : "numeric min-w-0 text-app-gray-500"}>
          {!balanceReady
            ? "주문 가능 확인 중…"
            : linkedPercent !== null
              ? `보유 잔고의 ${linkedPercent === 100 ? "전부" : `${linkedPercent}%`} · 잔고에 맞춰 바뀌어요`
              : side === "BUY"
                ? `주문 가능 ${fmtCredit(availableCredit, 2)} Credit`
                : `주문 가능 ${fmtQuantity(availableQuantity)}주`}
        </p>
        <p className="numeric text-app-gray-400">현재가 {fmtPrice(spot)}</p>
      </div>
    </div>
  );
}
