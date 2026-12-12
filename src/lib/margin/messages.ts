import type { MarginLimitReason, MarginExecution } from "./contracts";
import { fmtCredit, fmtQuantity, isDecimalInput, isPositiveDecimal } from "../format";
import { ApiError, errorMessage } from "../api";

const MARGIN_ERROR_MESSAGES: Record<string, string> = {
  MARGIN_NOT_ELIGIBLE: "마진 거래 자격(거래일 수 등)을 충족하지 않아요",
  MARGIN_BLOCKED: "마진 포지션 생성이 제한되어 있어요",
  MARGIN_MANAGER_OWN_SYMBOL: "발행사(매니저)는 자기 종목에 이 방향의 포지션을 열 수 없어요",
  MARGIN_BORROW_LIMIT: "차입 가능 한도를 초과했어요",
  MARGIN_POSITION_STATE: "현재 상태에서는 처리할 수 없는 포지션이에요",
  MARGIN_LIQUIDITY: "정산 유동성이 부족하여 주문을 체결할 수 없어요",
  MARGIN_RISK_LIMIT: "위험 비율이 기준 이하라 처리할 수 없어요. 유지 기준 이하에서는 전액 종료만 가능해요",
  MARGIN_INTEREST_PENDING: "이자 정산 작업이 진행 중이에요. 잠시 후 다시 시도해주세요",
  INSUFFICIENT_CREDIT: "Credit 잔액이 부족해요",
  SLIPPAGE_EXCEEDED: "허용한 슬리피지를 초과했어요",
  SYMBOL_HALTED: "이 종목은 거래가 정지됐어요",
  SYMBOL_DELIST_PENDING: "상장폐지가 예정된 종목이에요",
  SYMBOL_DELISTED: "상장폐지된 종목이에요",
  IDEMPOTENCY_KEY_REUSED: "동일한 요청이 이미 처리 중이거나 완료되었어요",
};

const MARGIN_LIMIT_REASON_LABELS: Record<MarginLimitReason, string> = {
  BORROW_LIMIT: "차입 한도",
  SLIPPAGE: "슬리피지",
  POOL_INVENTORY: "풀 재고",
  CREDIT_BALANCE: "가용 Credit",
  POOL_CREDIT: "풀 지급 여력",
  RISK_LIMIT: "위험 기준",
  NUMERIC_LIMIT: "금액·수량 한도",
};

export function marginLimitReasonLabel(reason: string): string {
  return Object.hasOwn(MARGIN_LIMIT_REASON_LABELS, reason)
    ? MARGIN_LIMIT_REASON_LABELS[reason as MarginLimitReason]
    : reason;
}

/** One-line explanation of how much of a clipped margin request was filled and why. */
export function marginPartialFillText(execution: MarginExecution): string {
  const amount = execution.action === "OPEN"
    ? `요청 담보 ${fmtCredit(execution.requested_collateral)} Credit 중 ${fmtCredit(execution.used_collateral)} Credit 사용`
    : `요청 ${fmtQuantity(execution.requested_quantity)}주 중 ${fmtQuantity(execution.filled_quantity)}주 정산`;
  const reasons = execution.limit_reasons.map(marginLimitReasonLabel).join("·");
  return reasons ? `${amount} · 제한: ${reasons}` : amount;
}

/**
 * Validates the server's maximum collateral (from a simulation or the
 * details of a zero-fill rejection) without converting it to a Number.
 */
export function marginMaxCollateral(source: unknown): string | null {
  const value =
    source instanceof ApiError ? source.details?.max_collateral : source;
  if (typeof value !== "string") return null;
  if (value === "0") return "0";
  return isDecimalInput(value, 16) && isPositiveDecimal(value) ? value : null;
}

export function marginErrorMessage(error: unknown): string {
  if (error instanceof ApiError && Object.hasOwn(MARGIN_ERROR_MESSAGES, error.code)) {
    return MARGIN_ERROR_MESSAGES[error.code];
  }
  return errorMessage(error);
}
