"use client";

import { Segmented } from "@/components/segmented";
import type { OrderFormModel, Side } from "./use-order-form";
import { useAccountLabels } from "@/components/account-labels";

export function AccountSideFields({ form }: { form: OrderFormModel }) {
  const {
    resolvedAccountId, onAccountChange, accountList, orderMode, setOrderMode, setLinkedPercent,
  } = form;
  const labels = useAccountLabels(accountList);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div role="group" aria-label="주문 방식" className="flex gap-1">
        {([
          ["MARKET", "시장가"],
          ["TRIGGER", "예약"],
        ] as const).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setOrderMode(mode)}
            aria-pressed={orderMode === mode}
            className="min-h-9 rounded-lg px-2 text-[15px] font-bold text-app-gray-400 hover:text-app-gray-600 aria-pressed:text-app-gray-900"
          >
            {label}
          </button>
        ))}
      </div>
      {accountList.length > 1 ? (
        <div role="group" className="flex gap-1.5 overflow-x-auto" aria-label="주문 계좌">
          {accountList.map((account) => (
            <button
              key={account.account_id}
              type="button"
              onClick={() => {
                onAccountChange(account.account_id);
                setLinkedPercent(null);
              }}
              aria-pressed={resolvedAccountId === account.account_id}
              className="min-h-8 shrink-0 rounded-lg bg-app-gray-100 px-2.5 text-[12px] font-semibold text-app-gray-500 aria-pressed:bg-app-blue-light aria-pressed:text-app-blue-dark"
            >
              {labels.get(account.account_id)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function SideField({ form }: { form: OrderFormModel }) {
  const {
    side, setSide, setLinkedPercent, setLimitPrice, setResult,
  } = form;
  return (
    <div className="p-3">
      <Segmented<Side>
        value={side}
        onChange={(next) => {
          setSide(next);
          setLinkedPercent(null);
          // A buy cap means nothing as a sell floor.
          setLimitPrice("");
          setResult(null);
        }}
        options={[
          { value: "BUY", label: "매수", tone: "buy" },
          { value: "SELL", label: "매도", tone: "sell" },
        ]}
      />
    </div>
  );
}
