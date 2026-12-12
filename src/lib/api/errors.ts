export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;
  readonly details?: Record<string, unknown>;
  readonly retryAfterMs?: number;
  readonly priorMutationUnresolved: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId = "",
    details?: Record<string, unknown>,
    retryAfterMs?: number,
    priorMutationUnresolved = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
    this.priorMutationUnresolved = priorMutationUnresolved;
  }
}

const MESSAGES: Record<string, string> = {
  PNL_HISTORY_UNAVAILABLE: "선택한 시점의 손익을 확인할 수 없어요",
  ICON_INVALID: "아이콘 URL과 이미지 형식·크기가 현재 거래소 규격에 맞는지 확인해주세요",
  ICON_REQUEST_CONFLICT: "아이콘 심사 상태가 변경됐어요. 내역을 새로고침해주세요",
  ISSUANCE_LIMIT: "가격 희석 한도를 넘어요. 예치 금액을 줄여주세요",
  ISSUANCE_COOLDOWN: "상장 직후 발행 금지 기간이거나 직전 발행 후 쿨다운 중이에요. 발행 가능 시각 이후에 다시 시도해주세요",
  USER_LISTING_DAILY_LIMIT: "오늘 상장할 수 있는 횟수를 모두 사용했어요",
  NETWORK_ERROR: "네트워크에 연결하지 못했어요",
  INVALID_RESPONSE: "서버 응답을 확인하지 못했어요",
  INVALID_REQUEST: "입력한 내용을 다시 확인해주세요",
  INVALID_BODY: "요청 형식이 올바르지 않아요",
  IDEMPOTENCY_REQUIRED: "요청을 다시 시도해주세요",
  IDEMPOTENCY_KEY_REUSED: "이미 처리된 요청이에요",
  IDEMPOTENCY_IN_PROGRESS: "요청을 처리 중이에요. 잠시 후 다시 시도해주세요",
  AUTH_FAILED: "본인 확인에 실패했어요",
  SESSION_INVALID: "로그인이 만료됐어요. 다시 로그인해주세요",
  ORIGIN_INVALID: "허용되지 않은 접근이에요",
  ORIGIN_FORBIDDEN: "허용되지 않은 접근이에요",
  CSRF_INVALID: "보안 토큰이 만료됐어요. 새로고침 후 다시 시도해주세요",
  STEP_UP_REQUIRED: "보안을 위해 패스키로 다시 인증해주세요",
  RECOVERY_RESTRICTED: "복구 모드에서는 사용할 수 없어요",
  DEVICE_LINK_INVALID: "연결 요청을 찾을 수 없어요. 새 코드를 받아주세요",
  DEVICE_LINK_EXPIRED: "코드가 만료됐어요. 새 코드를 받아주세요",
  DEVICE_LINK_RATE_LIMITED: "요청이 너무 많아요. 잠시 후 다시 시도해주세요",
  SESSION_SCOPE_FORBIDDEN: "이 연결된 기기에 허용되지 않은 기능이에요",
  DEVICE_LINK_LIMIT: "진행 중인 연결 요청이 너무 많아요. 잠시 후 다시 시도해주세요",
  ACCESS_DENIED: "접근 권한이 없어요",
  ACL_FORBIDDEN: "접근 권한이 없어요",
  NOT_FOUND: "대상을 찾을 수 없어요",
  USERNAME_TAKEN: "이미 사용 중인 아이디예요",
  PASSKEY_LIMIT_REACHED: "패스키는 최대 개수까지 등록할 수 있어요",
  LAST_PASSKEY_CANNOT_BE_DELETED: "마지막 패스키는 삭제할 수 없어요",
  PRIMARY_ACCOUNT_CANNOT_BE_DELETED: "대표 계좌는 삭제할 수 없어요",
  ACCOUNT_BALANCE_NOT_ZERO: "잔액이 남아 있는 계좌는 삭제할 수 없어요",
  ACCOUNT_LIMIT_REACHED: "더 이상 계좌를 만들 수 없어요",
  INSUFFICIENT_CREDIT: "Credit 잔액이 부족해요",
  INSUFFICIENT_SHARES: "보유 수량이 부족해요",
  SLIPPAGE_EXCEEDED: "허용한 슬리피지를 벗어났어요",
  GLOBAL_MARKET_HALTED: "전체 시장이 일시 정지됐어요",
  SYMBOL_HALTED: "이 종목은 거래가 정지됐어요",
  SYMBOL_DELIST_PENDING: "상장폐지가 예정된 종목이에요",
  SYMBOL_DELISTED: "상장폐지된 종목이에요",
  SYMBOL_BLACKLISTED: "사용할 수 없는 심볼이에요",
  ORDER_NOT_CANCELABLE: "취소할 수 없는 주문이에요",
  ORDER_REVISION_CONFLICT: "다른 곳에서 주문이 바뀌었어요. 새로고침 후 다시 시도해주세요",
  ORDER_NOT_AMENDABLE: "지금은 정정할 수 없는 주문이에요",
  ORDER_GROUP_NOT_CANCELABLE: "이미 끝나 취소할 수 없는 묶음 주문이에요",
  TRIGGER_EXPIRED: "이미 만료된 예약주문이에요",
  TRIGGER_FAILED: "예약주문이 실패했어요",
  TRANSFER_STATE_CONFLICT: "이미 처리된 요청이에요",
  TRANSFER_EXPIRED: "만료된 요청이에요",
  TRANSFER_POLICY_DISABLED: "송금 기능이 사용 중지됐어요",
  CONFIG_VERSION_CONFLICT: "설정이 변경됐어요. 다시 시도해주세요",
  RATE_LIMITED: "요청이 너무 많아요. 잠시 후 다시 시도해주세요",
  REGISTRATION_RATE_LIMITED: "가입 요청이 너무 많아요. 잠시 후 다시 시도해주세요",
  SERVICE_NOT_READY: "서비스가 준비 중이에요. 잠시 후 다시 시도해주세요",
  INTERNAL_ERROR: "일시적인 오류가 발생했어요",
};

/**
 * Why a device-linked session was refused: its network binding no longer
 * matches, the scope lacks the permission, or the route is never open to it.
 */
export function scopeDenialReason(error: unknown): "NETWORK_MISMATCH" | "PERMISSION" | "ROUTE" | null {
  if (!(error instanceof ApiError) || error.code !== "SESSION_SCOPE_FORBIDDEN") return null;
  const reason = error.details?.reason;
  return reason === "NETWORK_MISMATCH" || reason === "PERMISSION" || reason === "ROUTE" ? reason : "ROUTE";
}

export function errorMessage(error: unknown): string {
  if (scopeDenialReason(error) === "NETWORK_MISMATCH") {
    return "접속 위치가 바뀌어 이 연결을 더 이상 쓸 수 없어요";
  }
  if (error instanceof ApiError) {
    if (error.code === "INVALID_REQUEST" && error.details?.field === "deposit_credit" && error.details.reason === "too_large") {
      return "예치 금액이 발행 가능한 주식 수량 한도를 넘어요. 금액을 줄여주세요";
    }
    const message = Object.hasOwn(MESSAGES, error.code) ? MESSAGES[error.code] : undefined;
    return message || error.message || "요청을 처리하지 못했어요";
  }
  if (error instanceof Error) return error.message || "요청을 처리하지 못했어요";
  return "알 수 없는 오류가 발생했어요";
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code ? error.code === code : true);
}
