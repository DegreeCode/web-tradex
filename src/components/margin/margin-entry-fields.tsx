"use client";

import { InfoTip } from "@/components/info-tip";
import { ErrorBlock, InstrumentStateChip } from "@/components/primitives";
import { Segmented } from "@/components/segmented";
import { MarginCapacityPanel } from "./margin-capacity";
import { compareDecimal, fmtCredit, fmtPrice, isDecimalInput, scaleDecimal } from "@/lib/format";
import type { MarginSide } from "@/lib/margin";
import type { MarginCreateModel } from "./use-margin-create-form";
import { MarginSymbolOptions } from "./margin-symbol-options";

export function MarginEntryFields({ form }: { form: MarginCreateModel }) {
  const {
    eligibility, optionList, optionsPending, optionsFailed, retryOptions, resolvedSymbol, capacity,
    side, setSide, collateral, setCollateral, setSymbol, setLimitPrice, longEligible,
    shortEligible, selectedInstrument, collateralError, managerSideBlocked, availableCredit,
  } = form;
  return (
    <>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="margin-symbol" className="text-[13px] font-semibold text-app-gray-500">종목</label>
          {selectedInstrument ? (
            <span className="numeric text-[12px] text-app-gray-500">
              현재가 <b className="font-bold text-app-gray-900">{fmtPrice(selectedInstrument.curve_spot_price)}</b>
            </span>
          ) : null}
        </div>
        <select
          id="margin-symbol"
          disabled={optionsPending || optionList.length === 0}
          value={resolvedSymbol}
          onChange={(e) => {
            setSymbol(e.target.value);
            setLimitPrice("");
          }}
          className="mt-1.5 w-full min-w-0 max-w-full rounded-xl bg-app-gray-100 px-3 py-2.5 text-base md:text-[15px] font-semibold text-app-gray-900 focus:outline-2 focus:outline-app-blue"
        >
          {optionList.length === 0 ? <option value="">{optionsPending ? "종목 불러오는 중…" : "선택할 종목이 없어요"}</option> : null}
          <MarginSymbolOptions options={optionList} />
        </select>
        {optionsFailed ? <ErrorBlock message="종목 목록을 불러오지 못했어요." onRetry={() => void retryOptions()} /> : null}
        {selectedInstrument && selectedInstrument.state !== "TRADING" ? (
          <div className="mt-1.5 flex items-center gap-1.5">
            <InstrumentStateChip state={selectedInstrument.state} />
            <span className="text-[12px] font-medium text-app-red">
              거래가 제한된 종목이라 포지션을 열 수 없어요.
            </span>
          </div>
        ) : null}
      </div>

      <Segmented
        value={side}
        onChange={(val) => {
          setSide(val as MarginSide);
          // A Long's buy cap means nothing as a Short's sell floor.
          setLimitPrice("");
        }}
        options={[
          { value: "LONG", label: eligibility && !longEligible ? `롱 · ${eligibility.can_open ? "자격 없음" : "개설 제한"}` : "롱 · 오르면 수익", tone: "buy" },
          { value: "SHORT", label: eligibility && !shortEligible ? `숏 · ${eligibility.can_open ? "자격 없음" : "개설 제한"}` : "숏 · 내리면 수익", tone: "sell" },
        ]}
        className={[
          eligibility && !longEligible ? "[&>button:nth-of-type(1)]:opacity-50" : "",
          eligibility && !shortEligible ? "[&>button:nth-of-type(2)]:opacity-50" : "",
        ].join(" ")}
      />
      {managerSideBlocked ? (
        <p role="note" className="-mt-2 text-[12px] font-medium text-app-red">
          발행사(매니저)는 자기 종목에 {side === "LONG" ? "롱" : "숏"} 포지션을 열 수 없어요.
        </p>
      ) : null}

      <MarginCapacityPanel capacity={capacity} side={side} />

      <div>
        <div className="flex items-center gap-0.5">
          <label htmlFor="margin-collateral" className="text-[13px] font-semibold text-app-gray-500">담보</label>
          <InfoTip label="담보">
            차입 한도·풀 유동성·슬리피지·잔고를 넘으면 요청한 담보 중 체결 가능한 만큼만 사용해요. 쓰지 않은 담보는
            차감되지 않아요. 예상 결과 확인에서 지금 가능한 최대 담보를 볼 수 있어요.
          </InfoTip>
        </div>
        <div className="mt-1 flex items-baseline gap-1 border-b-2 border-app-gray-200 pb-1.5 focus-within:border-app-blue">
          <input
            id="margin-collateral"
            type="text"
            inputMode="decimal"
            value={collateral}
            placeholder="0"
            aria-invalid={Boolean(collateral && collateralError)}
            aria-describedby="margin-collateral-hint"
            onChange={(e) => {
              const val = e.target.value.replace(/,/g, "");
              if (val === "" || isDecimalInput(val, 16)) {
                setCollateral(val);
              }
            }}
            className="numeric w-full min-w-0 bg-transparent text-right text-[26px] font-bold text-app-gray-900 outline-none placeholder:text-app-gray-300"
          />
          <span className="shrink-0 text-[14px] font-semibold text-app-gray-400">Credit</span>
        </div>
        <div role="group" aria-label="사용 가능 금액 비율" className="mt-2.5 grid grid-cols-4 gap-1.5">
          {[10, 25, 50, 100].map((percent) => {
            const value = availableCredit
              ? percent === 100 ? availableCredit : scaleDecimal(availableCredit, percent / 100, 16)
              : null;
            return (
              <button
                key={percent}
                type="button"
                disabled={!value}
                onClick={() => value && setCollateral(value)}
                aria-pressed={Boolean(value && collateral) && compareDecimal(collateral, value ?? "0") === 0}
                className="min-h-9 rounded-lg bg-app-gray-100 text-[12px] font-semibold text-app-gray-600 hover:bg-app-gray-200 aria-pressed:bg-app-blue-light aria-pressed:text-app-blue-dark disabled:opacity-40"
              >
                {percent === 100 ? "최대" : `${percent}%`}
              </button>
            );
          })}
        </div>
        <p id="margin-collateral-hint" className={`numeric mt-2 text-[12px] ${collateral && collateralError ? "font-medium text-app-red" : "text-app-gray-500"}`}>
          {collateral && collateralError
            ? collateralError
            : availableCredit
              ? `사용 가능 ${fmtCredit(availableCredit, 2)} Credit`
              : "사용 가능 금액 확인 중…"}
        </p>
      </div>
    </>
  );
}
