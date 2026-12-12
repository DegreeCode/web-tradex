import type { MarketSymbol } from "../types";
import type { SymbolMetadataCache } from "./contracts";

const indexes = new WeakMap<MarketSymbol[], ReadonlyMap<string, number>>();

/** Each immutable symbol-list revision owns its lookup, including cross-tab replacements. */
export function symbolSlots(symbols: MarketSymbol[]): ReadonlyMap<string, number> {
  let slots = indexes.get(symbols);
  if (!slots) {
    const next = new Map<string, number>();
    symbols.forEach((row, index) => next.set(row.symbol, index));
    indexes.set(symbols, next);
    slots = next;
  }
  return slots;
}

export function metadataFor(cache: SymbolMetadataCache | null, symbol?: string): MarketSymbol | undefined {
  if (!cache || symbol === undefined) return undefined;
  const index = symbolSlots(cache.symbols).get(symbol);
  return index === undefined ? undefined : cache.symbols[index];
}
