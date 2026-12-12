"use client";

import { ChevronDown } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Collapse, ErrorBlock } from "@/components/primitives";
import { TradePolicy } from "@/components/exchange-policy";
import { SlippageFields } from "@/components/slippage-fields";
import { exitOrder, orderResult } from "./order/order-dialog-loaders";
import { errorMessage, isApiError } from "@/lib/api";
import { marginLimitReasonLabel } from "@/lib/margin";
import { slippageSummary } from "@/lib/slippage";
import { fmtCredit, fmtPrice, fmtQuantity } from "@/lib/format";
import { ScopeNotice } from "@/components/session-access";
import { TradingResultRow as ResultRow } from "@/components/trading-result-row";
import { useOrderForm, projectOrderInputs, type OrderInputs, type OrderFormProps } from "./order/use-order-form";
import { AccountSideFields, SideField } from "./order/account-side-fields";
import { TriggerFields } from "./order/trigger-fields";
import { AmountFields } from "./order/amount-fields";
import { Suspense, useEffect } from "react";

export type { OrderAccountState } from "./order/use-order-form";

export function OrderForm(props: OrderFormProps) {
  return <OrderFields {...projectOrderInputs(props)} />;
}

export function OrderFields(props: OrderInputs) {
  const form = useOrderForm(props);
  const {
    symbol, exchangeInfo, retryBalance, resolvedAccountId, side, orderMode, trailing,
    exitOpen, setExitOpen, advancedOpen, setAdvancedOpen, slippageSettings, setSlippageMode,
    setSlippage, setLimitPrice, result, setResult, placeOrder, tradeAccess, availableQuantity,
    balanceReady, balanceError, spot, trading, retry, validationError, simulationPayload,
    simulation, quote, submit, feedback,
  } = form;
  useEffect(() => {
    if (side === "SELL") exitOrder.preload();
  }, [side]);
  return (
    <>
      <div className="overflow-hidden rounded-2xl bg-card shadow-card">
        <SideField form={form} />

        <div className="space-y-5 px-4 pb-5">
          <AccountSideFields form={form} />
          {orderMode === "TRIGGER" ? <TriggerFields form={form} /> : null}
          <AmountFields form={form} />

          {orderMode === "MARKET" ? (
            <div className="rounded-xl bg-app-gray-50 p-3 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-app-gray-600">예상 체결</span>
                <button
                  type="button"
                  disabled={!simulationPayload || simulation.isFetching}
                  onClick={() => void simulation.refetch()}
                  className="min-h-8 rounded-lg px-1 font-semibold text-app-blue disabled:text-app-gray-400"
                >
                  {simulation.isFetching ? "계산 중…" : "예상 체결 확인"}
                </button>
              </div>
              {simulation.isError ? (
                <p role="status" className="mt-2 text-app-red">
                  {isApiError(simulation.error, "INSUFFICIENT_CREDIT")
                    ? "입력한 금액으로 최소 주문 수량을 살 수 없어요"
                    : errorMessage(simulation.error)}
                </p>
              ) : quote && !simulation.isFetching ? (
                <div role="group" className="mt-2 space-y-2 border-t border-app-gray-200 pt-2" aria-label="예상 체결 결과">
                  <ResultRow label="예상 체결 수량" value={`${fmtQuantity(quote.filled_quantity)}주`} />
                  <ResultRow label="예상 평균가" value={`${fmtPrice(quote.average_price)} Credit`} />
                  <ResultRow label="예상 수수료" value={`${fmtCredit(quote.fee)} Credit`} />
                  <ResultRow
                    label={side === "BUY" ? "예상 총 결제액" : "예상 수령액"}
                    value={`${fmtCredit(side === "BUY" ? quote.total_debit : quote.net_proceeds)} Credit`}
                  />
                  <ResultRow label="거래 후 커브 가격" value={`${fmtPrice(quote.curve_price_after)} Credit`} />
                  {quote.partially_filled ? (
                    <p className="text-app-red">
                      {quote.limit_reasons.length > 0
                        ? `${quote.limit_reasons.map(marginLimitReasonLabel).join("·")} 한도로 일부만 체결될 수 있어요.`
                        : "일부만 체결될 수 있어요."}
                    </p>
                  ) : null}
                  <p className="text-[12px] text-app-gray-500">현재 시점의 예상 결과예요. 실제 주문 시 가격·잔고·유동성을 다시 확인해요.</p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen((open) => !open)}
              aria-expanded={advancedOpen}
              className="flex min-h-9 w-full items-center justify-between gap-3 text-[13px] font-semibold text-app-gray-500 hover:text-app-gray-800"
            >
              고급 설정
              <span className="flex items-center gap-1 font-medium text-app-gray-400">
                {slippageSummary(slippageSettings, side, exchangeInfo?.trade.default_slippage_ppm, fmtPrice)}
                <ChevronDown
                  aria-hidden="true"
                  className={advancedOpen ? "size-4 rotate-180 transition-transform duration-250" : "size-4 transition-transform duration-250"}
                />
              </span>
            </button>

            <Collapse open={advancedOpen}>
              <div className="mt-2 space-y-2.5 rounded-xl bg-app-gray-50 p-3">
                <SlippageFields
                  side={side}
                  settings={slippageSettings}
                  onModeChange={setSlippageMode}
                  onSlippageChange={setSlippage}
                  onLimitPriceChange={setLimitPrice}
                  currentPrice={orderMode === "MARKET" ? spot : undefined}
                  trigger={orderMode === "TRIGGER"}
                  trailing={orderMode === "TRIGGER" && trailing}
                />
                <div className="border-t border-app-gray-200 pt-2">
                  <TradePolicy />
                </div>
              </div>
            </Collapse>
          </div>

          {balanceError ? (
            <ErrorBlock message={errorMessage(balanceError)} onRetry={() => void retryBalance()} />
          ) : null}

          <div className="space-y-2">
            {side === "SELL" ? <button type="button" disabled={!tradeAccess.allowed || !balanceReady || !trading || placeOrder.isPending} onClick={() => setExitOpen(true)} className="min-h-10 w-full rounded-xl bg-app-gray-100 text-sm font-semibold disabled:opacity-50">익절·손절 OCO 등록</button> : null}
            {tradeAccess.allowed ? null : <ScopeNotice reason={tradeAccess.reason} />}
            {feedback ? (
              <p role="status" aria-live="polite" className="text-center text-[13px] font-medium text-app-gray-500">{feedback}</p>
            ) : null}
            <button
              type="button"
              onClick={submit}
              disabled={!tradeAccess.allowed || placeOrder.isPending || (!retry.hasPayload && Boolean(validationError))}
              className={
                side === "BUY"
                  ? "h-12 w-full rounded-xl bg-app-red text-[16px] font-bold text-white hover:opacity-90 disabled:opacity-40 pressable"
                  : "h-12 w-full rounded-xl bg-app-blue text-[16px] font-bold text-white hover:opacity-90 disabled:opacity-40 pressable"
              }
            >
              {placeOrder.isPending
                ? "처리 중…"
                : orderMode === "TRIGGER"
                  ? "예약주문 등록"
                  : side === "BUY"
                    ? "매수하기"
                    : "매도하기"}
            </button>
          </div>
        </div>
      </div>

      <Suspense fallback={null}>
        <Dialog open={Boolean(result)} onOpenChange={(open) => !open && setResult(null)}>
          <DialogContent className="rounded-2xl">
            {result ? <orderResult.Component order={result} /> : null}
          </DialogContent>
        </Dialog>
        {exitOpen ? <exitOrder.Component key={`${symbol}-${resolvedAccountId}`} open onOpenChange={setExitOpen} symbol={symbol} accountId={resolvedAccountId} maxQuantity={availableQuantity} /> : null}
      </Suspense>
    </>
  );
}
