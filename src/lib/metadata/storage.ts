import { type SymbolMetadataCache, parseSymbolMetadataCache, SYMBOL_METADATA_CACHE_KEY } from "./contracts";

let memorySymbolMetadataCache: SymbolMetadataCache | null = null;

let stored: { revision: string | null; raw: string | null; cache: SymbolMetadataCache } | null = null;

/** The revision is first in the atomic record, so duplicate events need no full parse. */
export function parseStoredSymbolMetadataCache(raw: string): SymbolMetadataCache | null {
  const revision = /^\{"revision":"([a-zA-Z0-9-]+)"[,}]/.exec(raw)?.[1] ?? null;
  if (stored && (raw === stored.raw || (revision !== null && revision === stored.revision))) return stored.cache;
  const parsed = parseSymbolMetadataCache(JSON.parse(raw));
  if (parsed) {
    stored = { revision, raw: revision === null ? raw : null, cache: parsed };
  }
  return parsed;
}

export function readSymbolMetadataCache(): SymbolMetadataCache | null {
  if (memorySymbolMetadataCache) return memorySymbolMetadataCache;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SYMBOL_METADATA_CACHE_KEY);
    if (!raw) return null;
    const parsed = parseStoredSymbolMetadataCache(raw);
    if (parsed) {
      memorySymbolMetadataCache = parsed;
      return parsed;
    }
    window.localStorage.removeItem(SYMBOL_METADATA_CACHE_KEY);
  } catch {
    // Ignore malformed or unavailable browser storage and recover from REST.
  }
  return null;
}

export function writeSymbolMetadataCache(cache: SymbolMetadataCache): void {
  const previous = memorySymbolMetadataCache;
  memorySymbolMetadataCache = cache;
  if (previous?.symbols === cache.symbols && previous.next_since_version === cache.next_since_version) {
    if (stored?.cache === previous) stored.cache = cache;
    return;
  }
  if (typeof window === "undefined") return;
  try {
    // Keep the revision and exact API watermark atomic with the symbol list.
    const revision = crypto.randomUUID();
    const raw = JSON.stringify({ revision, ...cache });
    window.localStorage.setItem(SYMBOL_METADATA_CACHE_KEY, raw);
    stored = { revision, raw: null, cache };
  } catch {
    // In-memory state still serves this tab when storage is unavailable.
  }
}

export function clearSymbolMetadataCache(): void {
  memorySymbolMetadataCache = null;
  stored = null;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SYMBOL_METADATA_CACHE_KEY);
  } catch {
    // Ignore unavailable browser storage; the next sync can retry recovery.
  }
}

/** Adopts a cache another tab wrote (or dropped) without re-validating it. */
export function adoptSymbolMetadataCache(cache: SymbolMetadataCache | null): SymbolMetadataCache | null {
  const previous = memorySymbolMetadataCache;
  memorySymbolMetadataCache = cache;
  if (!cache) stored = null;
  return previous;
}
