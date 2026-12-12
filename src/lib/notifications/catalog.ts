import type { NotificationEventConfig } from "./contracts";
import { MARKET_EVENTS } from "./market-events";
import { ACCOUNT_ORDER_EVENTS } from "./account-order-events";

export const EVENT_CONFIG: Record<string, NotificationEventConfig> = { ...MARKET_EVENTS, ...ACCOUNT_ORDER_EVENTS };

const TITLE_EVENT_KEYS: Record<string, string> = {
  "종목 아이콘 게시 중단": "ICON_REVOKED",
  "종목 아이콘 승인 거절": "ICON_REJECTED",
  "가격 밴드 상단 도달": "CURVE_CEILING_REACHED",
  "global market halted": "GLOBAL_MARKET_HALTED",
  "global market resumed": "GLOBAL_MARKET_RESUMED",
  "symbol halted": "SYMBOL_HALTED",
  "symbol resumed": "SYMBOL_RESUMED",
  "trade executed": "TRADE_EXECUTED",
  "trigger amended": "TRIGGER_AMENDED",
  "trigger_activated": "TRIGGER_ACTIVATED",
  "trigger_retry_deferred": "TRIGGER_RETRY_DEFERRED",
  "trigger retry deferred": "TRIGGER_RETRY_DEFERRED",
  "예약 주문 체결 대기": "TRIGGER_RETRY_DEFERRED",
  "예약 주문 실행 시도": "TRIGGER_ACTIVATED",
  "예약 주문이 실행됐어요": "TRIGGER_ACTIVATED",
  "owner trade disclosure": "OWNER_TRADE",
  "owner stock transfer disclosure": "OWNER_STOCK_TRANSFER",
  "transfer updated": "transfer.updated",
  "symbol listed": "SYMBOL_LISTED",
  "symbol metadata changed": "SYMBOL_METADATA_CHANGED",
  "additional issuance": "ISSUANCE_CREATED",
  "lockup released": "LOCKUP_RELEASE",
  "delist scheduled": "DELIST_SCHEDULED",
  "delist canceled": "DELIST_CANCELED",
  "delist cancelled": "DELIST_CANCELED",
  "symbol delisted": "DELISTED",
  "inquiry reply": "inquiry.replied",
  "inquiry opened": "inquiry.opened",
  // Titles earlier app versions showed, which may still come back as titles.
  "종목 아이콘 게시가 중단됐어요": "ICON_REVOKED",
  "종목 아이콘 승인이 거절됐어요": "ICON_REJECTED",
  "시장 전체 거래가 중지됐어요": "GLOBAL_MARKET_HALTED",
  "시장 거래가 재개됐어요": "GLOBAL_MARKET_RESUMED",
  "거래가 체결됐어요": "TRADE_EXECUTED",
  "소유자 거래 공시": "OWNER_TRADE",
  "소유자 주식 이동 공시": "OWNER_STOCK_TRANSFER",
  "송금 상태가 변경됐어요": "transfer.updated",
  "종목 정보가 변경됐어요": "SYMBOL_METADATA_CHANGED",
  "락업 물량이 해제됐어요": "LOCKUP_RELEASE",
  "매니저가 변경됐어요": "MANAGER_CHANGED",
  "매니저가 강제 변경됐어요": "MANAGER_FORCED_CHANGE",
  "종목 거래가 중지됐어요": "SYMBOL_HALTED",
  "종목 거래가 재개됐어요": "SYMBOL_RESUMED",
  "예약 주문이 발동됐어요": "TRIGGER_ACTIVATED",
  "담보 비율을 확인해주세요": "margin.warning",
  "강제 청산이 시작됐어요": "margin.liquidation_started",
  "강제 청산이 완료됐어요": "margin.liquidation_completed",
  "문의에 답변이 도착했어요": "inquiry.replied",
  "패스키가 추가됐어요": "AUTH_PASSKEY_ADDED",
  "로그아웃됐어요": "AUTH_LOGOUT",
  "다른 세션이 종료됐어요": "AUTH_SESSIONS_REVOKED",
  "복구 수단이 변경됐어요": "AUTH_RECOVERY_ROTATED",
  "가입이 완료됐어요": "AUTH_SIGNUP",
  "로그인됐어요": "AUTH_LOGIN",
  "복구 인증이 완료됐어요": "AUTH_RECOVERY",
  "관리자 권한이 설정됐어요": "AUTH_SUPER_ADMIN_BOOTSTRAP",
};

export const REASON_LABELS: Record<string, string> = {
  HALT_EXPIRED: "거래정지 기간 종료",
  MANUAL: "관리자 조치",
  MAINTENANCE: "시스템 점검",
  // Why a trigger order could not run once its condition was met.
  POOL_INVENTORY_EMPTY: "시장에 남은 물량이 없어요",
  INSUFFICIENT_CREDIT: "Credit 잔액이 부족해요",
  INSUFFICIENT_SHARES: "보유 수량이 부족해요",
  "held shares are no longer available": "보유 수량이 부족해요",
  "invalid position quantity": "보유 수량이 맞지 않아요",
  SLIPPAGE_EXCEEDED: "허용한 슬리피지를 벗어났어요",
  INVALID_PRICE_TICK: "주문 가격 단위가 맞지 않아요",
  NUMERIC_OVERFLOW: "주문 금액이 너무 커요",
  GLOBAL_HALTED: "전체 시장 거래가 멈춰 있어요",
  SYMBOL_HALTED: "종목 거래가 멈춰 있어요",
  PARTY_OR_SYMBOL_UNAVAILABLE: "계좌나 종목을 더 이상 쓸 수 없어요",
  GROUP_CANCELED: "묶음 주문을 취소했어요",
  CREDIT_LIMIT_EXHAUSTED: "예산을 모두 사용했어요",
  OCO_PEER_EXECUTED: "반대쪽 익절·손절 주문이 체결됐어요",
  "paired OCO order executed": "반대쪽 익절·손절 주문이 체결됐어요",
};

export function notificationEventConfig(event: string | undefined): NotificationEventConfig | undefined {
  return event && Object.hasOwn(EVENT_CONFIG, event) ? EVENT_CONFIG[event] : undefined;
}

// Explicit aliases precede localized config titles. Duplicate titles keep their first event.
const titleIndex = new Map(Object.entries(TITLE_EVENT_KEYS));
for (const [event, config] of Object.entries(EVENT_CONFIG)) {
  const title = config.title.toLowerCase();
  if (!titleIndex.has(title)) titleIndex.set(title, event);
}

export function eventKeyFromTitle(title: string): string | undefined {
  return titleIndex.get(title.trim().toLowerCase().replace(/\s+/g, " "));
}
