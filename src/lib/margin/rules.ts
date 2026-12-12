import type { MarginEligibility, MarginSide, MarginPosition, MarginPositionsData, MarginStatus } from "./contracts";
import {
  isPositiveDecimal,
  compareDecimal,
  addDecimal,
  divideDecimal,
  multiplyDecimal,
  isDecimalInput,
} from "../format";

export function marginSideEligible(
  eligibility: Pick<MarginEligibility, "can_open" | "max_long_leverage" | "max_short_leverage"> | null | undefined,
  side: MarginSide,
): boolean {
  if (!eligibility?.can_open) return false;
  const maxLeverage = side === "LONG" ? eligibility.max_long_leverage : eligibility.max_short_leverage;
  if (typeof maxLeverage !== "string" || !isPositiveDecimal(maxLeverage)) return false;
  const comparison = compareDecimal(maxLeverage, "1.0");
  return side === "LONG" ? comparison > 0 : comparison >= 0;
}

export function isIndefiniteMarginBlock(blockedUntil: string | null | undefined): boolean {
  return typeof blockedUntil === "string" && new Date(blockedUntil).getUTCFullYear() >= 9999;
}

// risk_ratio_ppm = equity ÷ debt × 1,000,000; lower is riskier.
export function isMarginRiskAtOrBelow(
  riskRatioPpm: number | null,
  thresholdPpm: number | undefined,
): boolean {
  return riskRatioPpm !== null && thresholdPpm !== undefined && riskRatioPpm <= thresholdPpm;
}

export type MarginRiskLevel = "SAFE" | "WARNING" | "MAINTENANCE";

export function marginRiskLevel(
  riskRatioPpm: number | null,
  policy?: { warning_ppm: number; maintenance_ppm: number },
): MarginRiskLevel | null {
  if (riskRatioPpm === null || !policy) return null;
  if (riskRatioPpm <= policy.maintenance_ppm) return "MAINTENANCE";
  if (riskRatioPpm <= policy.warning_ppm) return "WARNING";
  return "SAFE";
}

export function estimateMarginReturnPercent(
  position: Pick<MarginPosition, "status" | "side" | "equity" | "collateral" | "borrowed_credit" | "leverage">,
): string | null {
  if (position.status !== "OPEN") return null;
  const decimal = (value: unknown): value is string =>
    typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value);
  if (!decimal(position.equity) || !decimal(position.collateral) || compareDecimal(position.collateral, "0") < 0) {
    return null;
  }

  let basis = position.collateral;
  if (position.side === "LONG") {
    if (!decimal(position.borrowed_credit) || compareDecimal(position.borrowed_credit, "0") < 0 ||
        !decimal(position.leverage) || compareDecimal(position.leverage, "1") <= 0) return null;
    // LONG collateral is residual cash, so recover the funded margin from
    // borrowing/leverage and include any remaining or subsequently added cash.
    basis = addDecimal(
      divideDecimal(position.borrowed_credit, addDecimal(position.leverage, "-1"), 16),
      position.collateral,
    );
  } else if (position.side !== "SHORT") {
    return null;
  }
  if (compareDecimal(basis, "0") <= 0) return null;
  const profit = addDecimal(position.equity, multiplyDecimal(basis, "-1", 16));
  return divideDecimal(multiplyDecimal(profit, "100", 16), basis, 16);
}

/** Slider bounds in tenths; a large server cap must not allocate one item per step. */
export function getLeverageBounds(
  side: MarginSide,
  maxLeverageStr: string,
): { min: number; max: number } | null {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(maxLeverageStr);
  if (!match) return null;
  // Discard extra decimal places so an option never exceeds the actual cap.
  const max = Number(BigInt(match[1]) * 10n + BigInt(match[2]?.[0] ?? "0"));
  const min = side === "LONG" ? 11 : 10;
  return Number.isSafeInteger(max) && max >= min ? { min, max } : null;
}

export function validateCollateralAmount(
  collateral: string,
  availableCredit?: string,
): string | null {
  if (!collateral || collateral.trim() === "") {
    return "담보 Credit을 입력해주세요";
  }
  if (!isDecimalInput(collateral, 16) || !isPositiveDecimal(collateral)) {
    return "담보는 0보다 큰 양수이며 소수점 이하 최대 16자리까지 입력할 수 있어요";
  }
  if (availableCredit !== undefined && compareDecimal(collateral, availableCredit) > 0) {
    return "계좌의 출금 가능 Credit이 부족해요";
  }
  return null;
}

export function validateLeverage(
  leverage: string,
  side: MarginSide,
  maxLeverageStr: string,
): string | null {
  if (!leverage || leverage.trim() === "") {
    return "레버리지를 선택하거나 입력해주세요";
  }
  if (!/^\d+(\.\d)?$/.test(leverage)) {
    return "레버리지는 0.1 단위로 입력해주세요 (예: 1.5)";
  }
  if (side === "LONG" && compareDecimal(leverage, "1") <= 0) {
    return "LONG 레버리지는 1.0을 초과해야 해요 (최소 1.1)";
  }
  if (side === "SHORT" && compareDecimal(leverage, "1") < 0) {
    return "SHORT 레버리지는 1.0 이상이어야 해요";
  }
  if (!getLeverageBounds(side, maxLeverageStr) || compareDecimal(leverage, maxLeverageStr) > 0) {
    return `허용된 최대 레버리지(${maxLeverageStr}x)를 초과할 수 없어요`;
  }
  return null;
}

export function validateReductionQuantity(
  quantity: string,
  remainingQuantity: string,
): string | null {
  if (!quantity || quantity.trim() === "") {
    return "정산할 수량을 입력해주세요";
  }
  if (!isDecimalInput(quantity, 8) || !isPositiveDecimal(quantity)) {
    return "수량은 0보다 큰 양수이며 소수점 이하 최대 8자리까지 입력할 수 있어요";
  }
  if (compareDecimal(quantity, remainingQuantity) >= 0) {
    return "부분 정산 수량은 남은 보유 수량보다 엄격히 작아야 해요 (전체 정산은 '전액 종료'를 이용하세요)";
  }
  return null;
}

// Socket events do not stream continuous valuations or every partial liquidation.
export const LIVE_MARGIN_STATUSES = new Set<MarginStatus>(["OPEN", "LIQUIDATING"]);

// LIQUIDATING and CUSTODY are still held; the system settles them.
const ACTIVE_MARGIN_STATUSES = new Set<MarginStatus>(["OPEN", "LIQUIDATING", "CUSTODY"]);

/** Whether a position is still held (not yet closed, liquidated or settled). */
export function isActiveMarginPosition(status: MarginStatus): boolean {
  return ACTIVE_MARGIN_STATUSES.has(status);
}

/** Pages are newest first, so even an all-closed page may precede older holdings. */
export function summarizeMarginPositions(pages: Pick<MarginPositionsData, "positions" | "page">[]) {
  const positions: MarginPosition[] = [];
  let openCount = 0;
  let totalCollateral = "0";
  let totalEquity = "0";
  let totalDebt = "0";
  for (const page of pages) {
    for (const position of page.positions) {
      positions.push(position);
      if (!isActiveMarginPosition(position.status)) continue;
      openCount++;
      totalCollateral = addDecimal(totalCollateral, position.collateral ?? "0");
      totalEquity = addDecimal(totalEquity, position.equity ?? "0");
      totalDebt = addDecimal(totalDebt, position.debt_value ?? "0");
    }
  }
  const partial = pages.at(-1)?.page?.has_more === true;
  return { positions, partial, openCount, totalCollateral, totalEquity, totalDebt };
}
