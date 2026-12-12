import type { Notification } from "../types";
import { notificationFacts } from "./body";

type TradingEventType =
  | "SYMBOL_HALTED"
  | "SYMBOL_RESUMED"
  | "GLOBAL_MARKET_HALTED"
  | "GLOBAL_MARKET_RESUMED"
  | "DELIST_SCHEDULED"
  | "DELIST_CANCELED"
  | "DELISTED"
  | "SYMBOL_LISTED"
  | "SYMBOL_METADATA_CHANGED"
  | "ICON_REVOKED";

const TRADING_EVENT_TYPES: ReadonlySet<TradingEventType> = new Set<TradingEventType>([
  "SYMBOL_HALTED",
  "SYMBOL_RESUMED",
  "GLOBAL_MARKET_HALTED",
  "GLOBAL_MARKET_RESUMED",
  "DELIST_SCHEDULED",
  "DELIST_CANCELED",
  "DELISTED",
  "SYMBOL_LISTED",
  "SYMBOL_METADATA_CHANGED",
  "ICON_REVOKED",
]);

function isTradingEventType(value: string): value is TradingEventType {
  return TRADING_EVENT_TYPES.has(value as TradingEventType);
}

export interface ParsedTradingNotification {
  eventType: TradingEventType;
  symbol?: string;
  reason?: string;
  halted_until?: string | null;
}

/**
 * Extracts explicit structured trading state event from a Notification.
 * NEVER infers trading changes from arbitrary prose.
 */
export function parseTradingNotification(
  notification: Notification | Record<string, unknown>,
): ParsedTradingNotification | null {
  if (!notification || typeof notification !== "object") return null;

  // 1. Check explicit structured payload if present
  const outerPayload = (notification as { payload?: Record<string, unknown> }).payload;
  if (outerPayload && typeof outerPayload === "object") {
    const pSymbol = typeof outerPayload.symbol === "string" ? outerPayload.symbol : undefined;
    const pReason = typeof outerPayload.reason === "string" ? outerPayload.reason : undefined;
    const pHaltedUntil = typeof outerPayload.halted_until === "string" ? outerPayload.halted_until : null;
    const pState = typeof outerPayload.state === "string" ? outerPayload.state : undefined;

    if (pState === "HALTED") {
      return { eventType: "SYMBOL_HALTED", symbol: pSymbol, reason: pReason, halted_until: pHaltedUntil };
    }
    if (pState === "TRADING") {
      return { eventType: "SYMBOL_RESUMED", symbol: pSymbol, reason: pReason };
    }
    if (pState === "DELIST_PENDING") {
      return { eventType: "DELIST_SCHEDULED", symbol: pSymbol, reason: pReason };
    }
    if (pState === "DELISTED") {
      return { eventType: "DELISTED", symbol: pSymbol, reason: pReason };
    }
    if (pState === "GLOBAL_HALTED") {
      return { eventType: "GLOBAL_MARKET_HALTED", symbol: pSymbol, reason: pReason, halted_until: pHaltedUntil };
    }
    if (pState === "RUNNING") {
      return { eventType: "GLOBAL_MARKET_RESUMED", symbol: pSymbol, reason: pReason };
    }
  }

  // 2. Check explicit event_type/event token on notification
  const explicitType = (notification as { event_type?: string; event?: string }).event_type ||
    (notification as { event_type?: string; event?: string }).event;
  const { parsed, title, titleEventKey } = notificationFacts(notification);
  if (explicitType && isTradingEventType(explicitType)) {
    return {
      eventType: explicitType,
      symbol: parsed.symbol,
      reason: parsed.reason,
    };
  }

  // 3. Structured parsing from body
  if (parsed.eventKey && isTradingEventType(parsed.eventKey)) {
    return {
      eventType: parsed.eventKey,
      symbol: parsed.symbol,
      reason: parsed.reason,
    };
  }

  // 4. Authoritative title match
  if (titleEventKey && isTradingEventType(titleEventKey)) {
    return {
      eventType: titleEventKey,
      symbol: parsed.symbol,
      reason: parsed.reason,
    };
  }

  // 5. Title exact enum match (e.g. title: "SYMBOL_HALTED")
  const titleTrimmed = title.trim();
  if (isTradingEventType(titleTrimmed)) {
    return {
      eventType: titleTrimmed,
      symbol: parsed.symbol,
      reason: parsed.reason,
    };
  }

  // Arbitrary prose or unrelated notifications return null
  return null;
}
