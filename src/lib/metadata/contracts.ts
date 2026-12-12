import type { MarketSymbol } from "../types";

export const MARKET_PAGE_SIZE = 200;

export const SYMBOL_METADATA_CACHE_KEY = "tradex:public-symbol-metadata:v1";

export const SYMBOL_METADATA_LOCK_KEY = `${SYMBOL_METADATA_CACHE_KEY}:bootstrap-lock`;

// icon_url was added to the public symbol DTO;
// reject the older local cache once so the new metadata is authoritative.
export const SYMBOL_METADATA_SCHEMA_VERSION = 3;

export const SYMBOL_METADATA_SYNC_MS = 60_000;

export const SYMBOL_BATCH_LIMIT = 200;

export const SYMBOL_BOOTSTRAP_LOCK_MS = 120_000;

export interface SymbolMetadataCache {
  schema_version: typeof SYMBOL_METADATA_SCHEMA_VERSION;
  symbols: MarketSymbol[];
  next_since_version: string;
  saved_at: number;
}

export interface SymbolChange {
  symbol: string;
  version: string;
  deleted: boolean;
}

export interface SymbolChanges {
  changes: SymbolChange[];
  has_more: boolean;
  next_since_version: string;
}

export interface SymbolBootstrapLock {
  token: string;
  expires_at: number;
}

export function compareVersion(a: string | undefined, b: string | undefined): number {
  if (!a || !b || a === b) return 0;
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const first = BigInt(a);
    const second = BigInt(b);
    return first > second ? 1 : first < second ? -1 : 0;
  }
  return a.localeCompare(b);
}

// The listing create response encodes an empty tag list as null.
export function withTagList(symbol: MarketSymbol): MarketSymbol {
  return Array.isArray(symbol.tags) ? symbol : { ...symbol, tags: [] };
}

export function isMarketSymbol(value: unknown): value is MarketSymbol {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.symbol === "string" &&
    row.symbol.length > 0 &&
    (row.manager_user_id === undefined || typeof row.manager_user_id === "string") &&
    typeof row.name === "string" &&
    typeof row.description === "string" &&
    Array.isArray(row.tags) &&
    row.tags.every((tag) => typeof tag === "string") &&
    (row.state === "TRADING" ||
      row.state === "HALTED" ||
      row.state === "DELIST_PENDING" ||
      row.state === "DELISTED") &&
    typeof row.total_supply === "string" &&
    typeof row.circulating_supply === "string" &&
    typeof row.locked_supply === "string" &&
    (row.curve_floor_price === undefined ||
      row.curve_floor_price === null ||
      typeof row.curve_floor_price === "string") &&
    (row.curve_ceiling_price === undefined ||
      row.curve_ceiling_price === null ||
      typeof row.curve_ceiling_price === "string") &&
    typeof row.listing_sequence === "number" &&
    Number.isFinite(row.listing_sequence) &&
    typeof row.listed_at === "string" &&
    typeof row.updated_at === "string" &&
    (row.halt_reason === null || typeof row.halt_reason === "string") &&
    (row.halted_at === null || typeof row.halted_at === "string") &&
    (row.halted_until === null || typeof row.halted_until === "string") &&
    typeof row.version === "string"
  );
}

export function parseSymbolMetadataCache(value: unknown): SymbolMetadataCache | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (
    row.schema_version !== SYMBOL_METADATA_SCHEMA_VERSION ||
    !Array.isArray(row.symbols) ||
    !row.symbols.every(isMarketSymbol) ||
    new Set(row.symbols.map((symbol) => symbol.symbol)).size !== row.symbols.length ||
    typeof row.next_since_version !== "string" ||
    row.next_since_version.length === 0 ||
    typeof row.saved_at !== "number" ||
    !Number.isFinite(row.saved_at)
  ) {
    return null;
  }
  return {
    schema_version: SYMBOL_METADATA_SCHEMA_VERSION,
    symbols: row.symbols,
    next_since_version: row.next_since_version,
    saved_at: row.saved_at,
  };
}

export function isSymbolChanges(value: unknown): value is SymbolChanges {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    Array.isArray(row.changes) &&
    row.changes.every((change) => {
      if (!change || typeof change !== "object") return false;
      const item = change as Record<string, unknown>;
      return (
        typeof item.symbol === "string" &&
        typeof item.version === "string" &&
        typeof item.deleted === "boolean"
      );
    }) &&
    typeof row.has_more === "boolean" &&
    typeof row.next_since_version === "string" &&
    row.next_since_version.length > 0
  );
}
