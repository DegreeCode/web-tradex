import { type NotificationTone, type NotificationPresentation, symbolPrefix } from "./contracts";
import type { Notification } from "../types";
import { notificationFacts, isOcoPeerExecutedReason, localizeReason, isEnumToken } from "./body";
import { notificationEventConfig } from "./catalog";
import { Bell, Info } from "lucide-react";

export const TONE_STYLES: Record<NotificationTone, { icon: string; body: string }> = {
  info: { icon: "bg-app-blue-light text-app-blue-dark", body: "text-app-gray-600" },
  success: { icon: "bg-app-green-light text-app-green", body: "text-app-gray-600" },
  warning: { icon: "bg-app-orange-light text-app-orange", body: "text-app-gray-600" },
  danger: { icon: "bg-app-red-light text-app-red", body: "text-app-gray-600" },
  neutral: { icon: "bg-app-gray-100 text-app-gray-600", body: "text-app-gray-500" },
};

export function presentNotification(notification: Notification): NotificationPresentation {
  const { parsed, titleEventKey } = notificationFacts(notification);
  const eventKey = notificationEventConfig(parsed.eventKey) ? parsed.eventKey : titleEventKey;
  const config = notificationEventConfig(eventKey);

  if (config) {
    const symbol = parsed.symbol;
    const ocoPeerCanceled = eventKey === "TRIGGER_CANCELED" && isOcoPeerExecutedReason(parsed.reason);
    let body = config.body(symbol);
    if (ocoPeerCanceled) {
      body = `${symbolPrefix(symbol)}예약 주문이 반대쪽 익절·손절 주문 체결로 자동 취소됐어요.`;
    } else if (eventKey === "TRADE_EXECUTED" && parsed.count !== undefined) {
      body = `${symbol ? `${symbol} ` : ""}거래 ${parsed.count}건이 체결됐어요.`;
    }
    // Moderation reasons are user-facing text; other reasons are codes. An
    // expiry's reason only restates the deadline the body already explains.
    const reason = parsed.reason && eventKey !== "TRIGGER_EXPIRED" && !ocoPeerCanceled
      ? (eventKey === "ICON_REJECTED" || eventKey === "ICON_REVOKED") ? parsed.reason : localizeReason(parsed.reason)
      : null;
    if (reason) {
      body = eventKey === "ICON_REJECTED"
        ? `${symbol ? `${symbol} ` : ""}아이콘 요청이 반려됐어요. 사유: ${reason}`
        : `${body} 사유: ${reason}`;
    }
    return { ...config, body, symbol };
  }

  const hasRawEventBody = Boolean(parsed.eventKey && isEnumToken(parsed.eventKey));
  if (hasRawEventBody) {
    return {
      title: "새 알림이 도착했어요",
      body: parsed.symbol ? `${parsed.symbol} 종목에 새 소식이 있어요.` : "새 소식이 있어요.",
      label: notification.kind === "SYSTEM" ? "공지" : "알림",
      icon: notification.kind === "SYSTEM" ? Bell : Info,
      tone: "neutral",
      symbol: parsed.symbol,
    };
  }

  return {
    title: notification.title,
    body: notification.body,
    label: notification.kind === "SYSTEM" ? "공지" : "알림",
    icon: notification.kind === "SYSTEM" ? Bell : Info,
    tone: "neutral",
  };
}
