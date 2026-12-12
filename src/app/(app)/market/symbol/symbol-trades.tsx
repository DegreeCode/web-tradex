"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { usePolledSymbolTicker, useSymbolTradeStream, useSymbolTrades } from "@/lib/hooks/trades";

type TradeResult = Pick<ReturnType<typeof useSymbolTrades>, "data" | "isLoading" | "isError" | "error" | "refetch">;
const TradesContext = createContext<TradeResult | null>(null);

export function SymbolTrades({ symbol, hydrated, children }: { symbol: string; hydrated: boolean; children: ReactNode }) {
  const { data, isLoading, isError, error, refetch } = useSymbolTrades(symbol, 150);
  useSymbolTradeStream(hydrated ? symbol : undefined, 150);
  usePolledSymbolTicker(symbol);
  const value = useMemo(() => ({ data, isLoading, isError, error, refetch }), [data, isLoading, isError, error, refetch]);
  return <TradesContext.Provider value={value}>{children}</TradesContext.Provider>;
}

export function useDisplayedTrades() {
  const result = useContext(TradesContext);
  if (!result) throw new Error("A symbol trade view requires SymbolTrades");
  return result;
}
