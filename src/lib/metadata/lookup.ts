import type { MarketSymbol } from "../types";
import type { SymbolMetadataCache } from "./contracts";

type SymbolList = readonly { symbol: string }[];
const indexes = new WeakMap<SymbolList, ReadonlyMap<string, number>>();

/** Each immutable symbol-list revision owns its lookup, including cross-tab replacements. */
export function symbolSlots(symbols: SymbolList): ReadonlyMap<string, number> {
  let slots = indexes.get(symbols);
  if (!slots) {
    const next = new Map<string, number>();
    symbols.forEach((row, index) => next.set(row.symbol, index));
    indexes.set(symbols, next);
    slots = next;
  }
  return slots;
}

/** Only use for a price-only copy. Additions, deletions and reorders need a new index. */
export function retainSymbolOrder(previous: SymbolList, next: SymbolList): void {
  const slots = indexes.get(previous);
  if (slots && previous.length === next.length) indexes.set(next, slots);
}

export function metadataFor(cache: SymbolMetadataCache | null, symbol?: string): MarketSymbol | undefined {
  if (!cache || symbol === undefined) return undefined;
  const index = symbolSlots(cache.symbols).get(symbol);
  return index === undefined ? undefined : cache.symbols[index];
}
