import type { ParsedNotificationBody } from "./contracts";
import { eventKeyFromTitle, notificationEventConfig, REASON_LABELS } from "./catalog";

export function isEnumToken(value: string): boolean {
  return (
    /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value) ||
    /^[a-z][a-z0-9]*(?:\.[a-z0-9_]+)+$/.test(value)
  );
}

export function parseNotificationBody(body: string): ParsedNotificationBody {
  const trimmed = body.trim();
  // These backend events use prose instead of an event token in the body.
  const attempt = /^(?:(?<symbol>[^\s:]+)\s+)?발동 조건을 만족해 체결을 시도합니다\. 체결 결과는 주문 상태에서 확인하세요\.(?:\s*:\s*(?<reason>.+))?$/.exec(trimmed);
  const deferred = /^(?:(?<symbol>[^\s:]+)\s+)?허용 슬리피지를 초과해 체결을 기다립니다\.(?:\s*:\s*(?<reason>.+))?$/.exec(trimmed);
  if (attempt || deferred) {
    const groups = (attempt ?? deferred)?.groups;
    return {
      eventKey: attempt ? "TRIGGER_ACTIVATED" : "TRIGGER_RETRY_DEFERRED",
      symbol: groups?.symbol,
      reason: groups?.reason?.trim() ?? (deferred ? "SLIPPAGE_EXCEEDED" : undefined),
    };
  }
  // "TRIGGER_FAILED: INSUFFICIENT_CREDIT" has no symbol; without this the
  // general pattern below reads the event as the symbol and the reason as the event.
  const unscoped = /^(?<event>[A-Za-z][A-Za-z0-9_.-]*)\s*:\s*(?<reason>.+)$/.exec(trimmed);
  if (unscoped?.groups?.event && notificationEventConfig(unscoped.groups.event)) {
    return { eventKey: unscoped.groups.event, reason: unscoped.groups.reason.trim() };
  }
  const batch = /^(?<symbol>[^\s:]+):\s*(?<count>\d+)\s+trade\(s\)\s+executed$/i.exec(
    trimmed,
  );
  if (batch?.groups?.symbol && batch.groups.count) {
    return {
      eventKey: "TRADE_EXECUTED",
      symbol: batch.groups.symbol,
      count: Number(batch.groups.count),
    };
  }

  const event = /^(?:(?<symbol>[^\s:]+)\s*:?\s+)?(?<event>[A-Za-z][A-Za-z0-9_.-]*)(?:\s+(?:알림|공시))?(?:\s*:\s*(?<reason>.+))?$/.exec(
    trimmed,
  );
  const eventKey = event?.groups?.event;
  if (!eventKey || (!notificationEventConfig(eventKey) && !isEnumToken(eventKey))) return {};
  return {
    eventKey,
    symbol: event.groups?.symbol,
    reason: event.groups?.reason?.trim(),
  };
}

/** Returns a readable reason, or null for an unknown code users can't act on. */
export function localizeReason(reason: string): string | null {
  if (Object.hasOwn(REASON_LABELS, reason)) return REASON_LABELS[reason];
  return isEnumToken(reason) ? null : reason;
}

/** Stored OCO cancellation notices use prose; domain events can keep the token. */
export function isOcoPeerExecutedReason(reason: string | undefined): boolean {
  return reason === "OCO_PEER_EXECUTED" || reason === "paired OCO order executed";
}

interface NotificationFacts {
  body: string;
  title: string;
  parsed: ParsedNotificationBody;
  titleEventKey?: string;
}

const factsByNotification = new WeakMap<object, NotificationFacts>();

export function notificationFacts(notification: { body?: unknown; title?: unknown }): NotificationFacts {
  const body = typeof notification.body === "string" ? notification.body : "";
  const title = typeof notification.title === "string" ? notification.title : "";
  const cached = factsByNotification.get(notification);
  if (cached && cached.body === body && cached.title === title) return cached;
  const facts = { body, title, parsed: parseNotificationBody(body), titleEventKey: eventKeyFromTitle(title) };
  factsByNotification.set(notification, facts);
  return facts;
}
