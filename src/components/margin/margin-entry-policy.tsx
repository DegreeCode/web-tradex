"use client";

import { TradePolicy, MarginInterestPolicy } from "@/components/exchange-policy";
import { SlippageFields } from "@/components/slippage-fields";
import { slippageSummary } from "@/lib/slippage";
import { ChevronDown } from "lucide-react";
import { Collapse } from "@/components/primitives";
import { fmtPrice } from "@/lib/format";
import type { MarginCreateModel } from "./use-margin-create-form";

export function MarginEntryPolicy({ form }: { form: MarginCreateModel }) {
  const {
    exchangeInfo, showAdvanced, setShowAdvanced, showPolicy, setShowPolicy, slippageSettings,
    setSlippageMode, setSlippage, setLimitPrice, selectedInstrument, tradeSide,
  } = form;
  return (
    <div>
      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        aria-expanded={showAdvanced}
        className="flex w-full items-center justify-between gap-3 text-[13px] font-semibold text-app-gray-500 hover:text-app-gray-800"
      >
        고급 설정
        <span className="flex items-center gap-1 font-medium text-app-gray-400">
          {slippageSummary(slippageSettings, tradeSide, exchangeInfo?.trade.default_slippage_ppm, fmtPrice)}
          <ChevronDown className={`size-4 transition-transform duration-250 ${showAdvanced ? "rotate-180" : ""}`} />
        </span>
      </button>
      <Collapse open={showAdvanced}>
        <div className="mt-2 space-y-2.5 rounded-xl bg-app-gray-50 p-3">
          <SlippageFields
            side={tradeSide}
            settings={slippageSettings}
            onModeChange={setSlippageMode}
            onSlippageChange={setSlippage}
            onLimitPriceChange={setLimitPrice}
            currentPrice={selectedInstrument?.curve_spot_price}
          />
        </div>
      </Collapse>

      <button
        type="button"
        onClick={() => setShowPolicy(!showPolicy)}
        aria-expanded={showPolicy}
        className="mt-2 flex w-full items-center justify-between gap-3 text-[13px] font-semibold text-app-gray-500 hover:text-app-gray-800"
      >
        수수료·이자·청산 규칙
        <ChevronDown className={`size-4 text-app-gray-400 transition-transform duration-250 ${showPolicy ? "rotate-180" : ""}`} />
      </button>
      <Collapse open={showPolicy}>
        <div className="mt-2 space-y-2">
          <MarginInterestPolicy />
          <TradePolicy />
        </div>
      </Collapse>
    </div>
  );
}
