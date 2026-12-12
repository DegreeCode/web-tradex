"use client";

import { AlertTriangle } from "lucide-react";
import { fmtQuantity } from "@/lib/format";
import type { MarginSide } from "@/lib/margin";
import { MAX_MARGIN_CLOSURE_ROUNDS } from "@/lib/margin-close-all";
import { MarginReturn } from "./margin-return";
import type { CloseAllFlow, ProfitLossFilter } from "./use-margin-close-all-flow";
import { PositionHeading } from "./margin-close-all-position";

const selectStyle = "mt-1 min-h-10 w-full rounded-xl border border-app-gray-200 bg-card px-3 text-[13px] text-app-gray-900";

export function MarginCloseAllSelection({ form }: { form: CloseAllFlow }) {
  const {
    allowed, targets, side, setSide, symbols, setSymbols, profitLoss, setProfitLoss, symbolOptions,
    selectedSymbols, selection,
  } = form;
  return (
    <div className="min-w-0 space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="min-w-0 text-[12px] font-semibold text-app-gray-600">
          청산 방향
          <select
            value={side}
            onChange={(event) => setSide(event.target.value as MarginSide | "ALL")}
            className={selectStyle}
            disabled={!allowed}
          >
            <option value="ALL">전체</option>
            <option value="LONG">롱만</option>
            <option value="SHORT">숏만</option>
          </select>
        </label>
        <label className="min-w-0 text-[12px] font-semibold text-app-gray-600">
          청산 종목
          <select
            value={symbols === null ? "ALL" : "SELECTED"}
            onChange={(event) => setSymbols(event.target.value === "ALL" ? null : [])}
            className={selectStyle}
            disabled={!allowed}
          >
            <option value="ALL">전체 종목</option>
            <option value="SELECTED">특정 종목</option>
          </select>
        </label>
        <label className="min-w-0 text-[12px] font-semibold text-app-gray-600">
          손익
          <select
            value={profitLoss}
            onChange={(event) => setProfitLoss(event.target.value as ProfitLossFilter)}
            className={selectStyle}
            disabled={!allowed}
          >
            <option value="ALL">전체</option>
            <option value="PROFIT">수익 중만</option>
            <option value="LOSS">손실 중만</option>
          </select>
        </label>
      </div>
      {symbols !== null ? (
        <fieldset disabled={!allowed} className="space-y-2">
          <legend className="text-[12px] font-semibold text-app-gray-600">종목 선택 (복수 선택)</legend>
          <div className="grid max-h-32 grid-cols-2 gap-2 overflow-y-auto">
            {symbolOptions.map((symbol) => (
              <label key={symbol} className="flex min-w-0 items-center gap-2 rounded-xl border border-app-gray-200 p-2 text-[13px] text-app-gray-900">
                <input
                  type="checkbox"
                  name="margin-close-symbol"
                  value={symbol}
                  checked={selectedSymbols?.has(symbol) ?? false}
                  className="size-4 shrink-0 accent-app-red"
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSymbols((previous) => checked
                      ? [...(previous ?? []), symbol]
                      : (previous ?? []).filter((value) => value !== symbol));
                  }}
                />
                <span className="min-w-0 break-all">{symbol}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <p role="status" className="numeric text-[13px] font-semibold text-app-gray-900">
        청산 대상 {selection.length}개 / 보유 중 {targets.length}개
      </p>
      <p className="text-[12px] leading-relaxed text-app-gray-500">
        손익 조건은 조회 시점의 추정 수익률로 판단해요. 각 청산을 실행하기 전 가격이 바뀌면 표시된 손익과 다르게 정산될 수 있어요.
        수익률이 0%로 표시되거나 추정할 수 없는 포지션은 손익 ‘전체’에만 포함해요.
      </p>
      {selection.length === 0 ? (
        <p className="text-[12px] text-app-gray-500">선택 조건에 맞는 포지션이 없어요. 방향·종목·손익 조건을 다시 선택해주세요.</p>
      ) : null}
      <ul aria-label="전량 청산 대상" className="max-h-48 space-y-2 overflow-y-auto">
        {selection.map(({ position }) => (
          <li key={position.position_id} className="min-w-0 rounded-xl bg-app-gray-50 p-3">
            <PositionHeading position={position} />
            <p className="numeric mt-1 break-all text-[12px] text-app-gray-600">잔여 수량 {fmtQuantity(position.quantity)}주</p>
            <p className="mt-1 text-[12px] text-app-gray-500">추정 수익률 <MarginReturn position={position} /></p>
          </li>
        ))}
      </ul>
      <div className="flex items-start gap-2.5 rounded-xl bg-app-red-light p-3 text-[12px] text-app-red">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <p className="leading-relaxed">
          선택한 방향·종목·손익 조건에 모두 맞는 포지션의 남은 수량 전체를 순서대로 시장가 정산해요. 서버 기본 슬리피지를 적용하고, 수수료와 이자를 제외한 Credit을 이 계좌로 돌려받아요.
          일부만 체결되면 남은 수량을 새 현재가 기준으로 최대 {MAX_MARGIN_CLOSURE_ROUNDS}회까지 자동 재정산해요. 이 때문에 최종 평균 정산 가격이 시작 시점 가격보다 불리할 수 있어요.
          유동성·풀 재고·Credit 한도 등으로 수량이 줄지 않으면 남은 포지션은 일부 종료로 남을 수 있어요. 전체 종료된 포지션의 예약 종료 주문은 자동 취소돼요.
        </p>
      </div>
    </div>
  );
}
