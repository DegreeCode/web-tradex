import { metadataFor } from "../metadata/lookup";
import type { InstrumentState, Notification, MarketState } from "../types";
import type { QueryClient } from "@tanstack/react-query";
import {
  lastTradingEventTimestamps,
  GLOBAL_EVENT_KEY,
  noteTradingEventTime,
  writeMarketStateCache,
  canonicalSymbol,
} from "./state";
import { parseTradingNotification } from "../notifications/trading";
import { refreshSymbolMetadata, refreshMissingSymbolMetadata } from "./refresh";
import { readSymbolMetadataCache } from "../symbol-metadata";
import { applySymbolTradingState } from "./symbol-state";

const NOTIFIED_SYMBOL_STATE: Partial<Record<string, InstrumentState>> = {
  SYMBOL_HALTED: "HALTED",
  SYMBOL_RESUMED: "TRADING",
  DELIST_CANCELED: "TRADING",
  SYMBOL_LISTED: "TRADING",
  DELIST_SCHEDULED: "DELIST_PENDING",
  DELISTED: "DELISTED",
};

function applyGlobalMarketNotification(
  queryClient: QueryClient,
  notification: Notification,
  halted: boolean,
  reason: string | undefined,
  haltedUntil: string | null | undefined,
): void {
  const eventTime = Date.parse(notification.created_at);
  const lastGlobal = lastTradingEventTimestamps.get(GLOBAL_EVENT_KEY);
  if (lastGlobal !== undefined && (!Number.isFinite(eventTime) || eventTime <= lastGlobal)) return;

  const current = queryClient.getQueryData<MarketState>(["market-state"]);
  const changedAt = current?.changed_at ? Date.parse(current.changed_at) : NaN;
  if (Number.isFinite(changedAt) && (!Number.isFinite(eventTime) || eventTime < changedAt)) return;

  noteTradingEventTime(GLOBAL_EVENT_KEY, eventTime);
  const changed = notification.created_at || current?.changed_at || new Date().toISOString();
  const nextState: MarketState = halted
    ? {
        state: "GLOBAL_HALTED",
        reason: reason || current?.reason || null,
        halted_at: notification.created_at || current?.halted_at || null,
        halted_until: haltedUntil ?? current?.halted_until ?? null,
        changed_at: changed,
      }
    : { state: "RUNNING", reason: null, halted_at: null, halted_until: null, changed_at: changed };
  // The public market_state stream (or the disconnected poll) stays authoritative.
  queryClient.setQueryData<MarketState>(["market-state"], nextState);
  writeMarketStateCache(nextState);
}

export function applyTradingNotification(queryClient: QueryClient, notification: Notification): void {
  const tradingEvent = parseTradingNotification(notification);
  if (!tradingEvent) return;
  const { eventType, symbol: rawSymbol, reason, halted_until } = tradingEvent;

  if (eventType === "GLOBAL_MARKET_HALTED" || eventType === "GLOBAL_MARKET_RESUMED") {
    applyGlobalMarketNotification(queryClient, notification, eventType === "GLOBAL_MARKET_HALTED", reason, halted_until);
    return;
  }

  const symbol = canonicalSymbol(rawSymbol);
  if (!symbol) return;
  if (eventType === "SYMBOL_METADATA_CHANGED" || eventType === "ICON_REVOKED") {
    void refreshSymbolMetadata(queryClient, symbol);
    return;
  }
  const nextState = NOTIFIED_SYMBOL_STATE[eventType];
  if (!nextState) return;

  const payload = (notification as { payload?: Record<string, unknown> }).payload;
  const version = typeof payload?.version === "string" || typeof payload?.version === "number"
    ? payload.version
    : undefined;
  const apply = () => applySymbolTradingState(
    queryClient,
    symbol,
    nextState,
    reason,
    notification.created_at,
    halted_until,
    notification.created_at,
    notification.created_at ? Date.parse(notification.created_at) : undefined,
    version,
  );
  if (!metadataFor(readSymbolMetadataCache(), symbol)) {
    // Re-read the latest row and event watermark when the shared batch returns.
    void refreshMissingSymbolMetadata(queryClient, symbol).then(apply);
    return;
  }
  apply();
  void refreshSymbolMetadata(queryClient, symbol);
}
