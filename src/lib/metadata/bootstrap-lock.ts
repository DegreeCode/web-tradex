import {
  type SymbolBootstrapLock,
  SYMBOL_METADATA_LOCK_KEY,
  SYMBOL_BOOTSTRAP_LOCK_MS,
  type SymbolMetadataCache,
  SYMBOL_METADATA_CACHE_KEY,
} from "./contracts";
import { readSymbolMetadataCache } from "./storage";

function parseSymbolBootstrapLock(value: string | null): SymbolBootstrapLock | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return null;
    const row = parsed as Record<string, unknown>;
    if (
      typeof row.token !== "string" ||
      typeof row.expires_at !== "number" ||
      !Number.isFinite(row.expires_at)
    ) {
      return null;
    }
    return { token: row.token, expires_at: row.expires_at };
  } catch {
    return null;
  }
}

export function tryAcquireSymbolBootstrapLock(): string | null {
  if (typeof window === "undefined") return "server";
  const now = Date.now();
  try {
    const current = parseSymbolBootstrapLock(window.localStorage.getItem(SYMBOL_METADATA_LOCK_KEY));
    if (current && current.expires_at > now) return null;
    const token = `${now.toString(36)}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(
      SYMBOL_METADATA_LOCK_KEY,
      JSON.stringify({ token, expires_at: now + SYMBOL_BOOTSTRAP_LOCK_MS }),
    );
    const verified = parseSymbolBootstrapLock(window.localStorage.getItem(SYMBOL_METADATA_LOCK_KEY));
    return verified?.token === token ? token : null;
  } catch {
    // If storage is unavailable there is no cross-tab state to coordinate.
    return `${now.toString(36)}-memory`;
  }
}

export function releaseSymbolBootstrapLock(token: string): void {
  if (typeof window === "undefined" || token === "server") return;
  try {
    const current = parseSymbolBootstrapLock(window.localStorage.getItem(SYMBOL_METADATA_LOCK_KEY));
    if (current?.token === token) window.localStorage.removeItem(SYMBOL_METADATA_LOCK_KEY);
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function waitForSymbolMetadataCache(maxWaitMs: number): Promise<SymbolMetadataCache | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const deadline = Date.now() + maxWaitMs;
    let timer: number | undefined;
    let finished = false;

    const finish = (cache: SymbolMetadataCache | null) => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      resolve(cache);
    };

    const check = () => {
      if (finished) return;
      // Storage events can arrive between checks; keep exactly one timer.
      if (timer !== undefined) window.clearTimeout(timer);
      const cache = readSymbolMetadataCache();
      if (cache || Date.now() >= deadline) {
        finish(cache);
        return;
      }
      try {
        const lock = parseSymbolBootstrapLock(window.localStorage.getItem(SYMBOL_METADATA_LOCK_KEY));
        // The owner may have failed or closed its lock early. Retry ownership
        // immediately instead of blocking this tab for the full lock lifetime.
        if (!lock || lock.expires_at <= Date.now()) {
          finish(null);
          return;
        }
      } catch {
        finish(null);
        return;
      }
      timer = window.setTimeout(check, 250);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === SYMBOL_METADATA_CACHE_KEY || event.key === SYMBOL_METADATA_LOCK_KEY) {
        check();
      }
    };

    window.addEventListener("storage", onStorage);
    check();
  });
}
