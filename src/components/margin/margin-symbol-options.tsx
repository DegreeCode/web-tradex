"use client";

import { useMemo, useState, memo } from "react";
import { useInstruments } from "@/lib/hooks/market";
import type { Instrument } from "@/lib/types";

type SymbolOption = Pick<Instrument, "symbol" | "name" | "state">;

// Preserve the option list through quote-only updates so the form and its
// option elements only rerender when a displayed field or list order changes.
function createOptionSelector() {
  let previous: SymbolOption[] = [];
  return (rows: Instrument[]) => {
    if (rows.length === previous.length && rows.every((row, index) => {
      const option = previous[index];
      return row.symbol === option.symbol && row.name === option.name && row.state === option.state;
    })) return previous;
    previous = rows.map(({ symbol, name, state }) => ({ symbol, name, state }));
    return previous;
  };
}

export function useMarginSymbolOptions() {
  const query = useInstruments();
  const [select] = useState(createOptionSelector);
  const optionList = useMemo(() => select(query.data ?? []), [select, query.data]);
  return { optionList, optionsPending: query.isPending, optionsFailed: query.isError, retryOptions: query.refetch };
}

export const MarginSymbolOptions = memo(function MarginSymbolOptions({ options }: { options: SymbolOption[] }) {
  return options.map((inst) => (
    <option key={inst.symbol} value={inst.symbol}>
      {inst.symbol === inst.name ? inst.symbol : `${inst.symbol} · ${inst.name}`}{inst.state !== "TRADING" ? " (거래 제한)" : ""}
    </option>
  ));
});
