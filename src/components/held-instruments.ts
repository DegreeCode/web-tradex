"use client";

import { useMemo } from "react";
import type { Instrument, Portfolio } from "@/lib/types";

const EMPTY_INSTRUMENTS: Instrument[] = [];

// A normal ticker update retains listing order. Remember only the held
// symbols' slots, and look them up again after a listing moves or disappears.
function createHeldSelector(portfolios: Portfolio[]) {
  const slots = new Map<string, number>();
  for (const portfolio of portfolios) {
    for (const { symbol } of portfolio.positions) slots.set(symbol, -1);
  }
  let previous = new Map<string, Instrument>();
  return (rows: Instrument[]) => {
    let next: Map<string, Instrument> | undefined;
    const missing = new Set<string>();
    function update(symbol: string, row?: Instrument) {
      if (previous.get(symbol) === row) return;
      next ??= new Map(previous);
      if (row) next.set(symbol, row);
      else next.delete(symbol);
    }
    for (const [symbol, slot] of slots) {
      if (rows[slot]?.symbol === symbol) update(symbol, rows[slot]);
      else missing.add(symbol);
    }
    if (missing.size) {
      for (let slot = 0; slot < rows.length && missing.size; slot++) {
        const row = rows[slot];
        if (missing.delete(row.symbol)) {
          slots.set(row.symbol, slot);
          update(row.symbol, row);
        }
      }
      for (const symbol of missing) update(symbol);
    }
    if (next) previous = next;
    return previous;
  };
}

export function useHeldInstruments(portfolios: Portfolio[], instruments?: Instrument[]) {
  const select = useMemo(() => createHeldSelector(portfolios), [portfolios]);
  return useMemo(() => select(instruments ?? EMPTY_INSTRUMENTS), [select, instruments]);
}
