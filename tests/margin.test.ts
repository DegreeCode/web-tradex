import test from "node:test";
import assert from "node:assert/strict";

import {
  getLeverageBounds,
  isIndefiniteMarginBlock,
  estimateMarginReturnPercent,
  validateCollateralAmount,
  validateLeverage,
  validateReductionQuantity,
  marginErrorMessage,
  marginMaxCollateral,
  marginLimitReasonLabel,
  marginPartialFillText,
  marginSideEligible,
  summarizeMarginPositions,
  type MarginPosition,
} from "../src/lib/margin";
import { ApiError } from "../src/lib/api";

test("position totals remain partial when older positions have not been loaded", () => {
  const closed = { status: "CLOSED", collateral: "0", equity: "0", debt_value: "0" } as MarginPosition;
  const open = { status: "OPEN", collateral: "0.1", equity: "1.23", debt_value: "9" } as MarginPosition;
  const first = { positions: [closed], page: { has_more: true, next_cursor: "older" } };
  const partial = summarizeMarginPositions([first]);
  assert.equal(partial.partial, true);
  assert.equal(partial.openCount, 0);
  const all = summarizeMarginPositions([
    first, { positions: [open], page: { has_more: false, next_cursor: null } },
  ]);
  assert.deepEqual(all, {
    positions: [closed, open], partial: false, openCount: 1,
    totalCollateral: "0.1", totalEquity: "1.23", totalDebt: "9",
  });
});

test("marginSideEligible checks LONG and SHORT tiers independently", () => {
  const longOnly = { can_open: true, max_long_leverage: "2.0", max_short_leverage: "0.9" };
  assert.equal(marginSideEligible(longOnly, "LONG"), true);
  assert.equal(marginSideEligible(longOnly, "SHORT"), false);

  const shortOnly = { can_open: true, max_long_leverage: "1.0", max_short_leverage: "1.0" };
  assert.equal(marginSideEligible(shortOnly, "LONG"), false);
  assert.equal(marginSideEligible(shortOnly, "SHORT"), true);

  const both = { ...longOnly, max_short_leverage: "1.5" };
  assert.equal(marginSideEligible(both, "LONG"), true);
  assert.equal(marginSideEligible(both, "SHORT"), true);
  assert.equal(marginSideEligible({ ...both, can_open: false }, "LONG"), false);
  assert.equal(marginSideEligible({ ...both, can_open: false }, "SHORT"), false);
});

test("marginSideEligible compares exact decimal tiers at the 1x boundary", () => {
  const eligibility = { can_open: true, max_long_leverage: "1.0000000000000001", max_short_leverage: "0.9999999999999999" };
  assert.equal(marginSideEligible(eligibility, "LONG"), true);
  assert.equal(marginSideEligible(eligibility, "SHORT"), false);
  assert.equal(marginSideEligible({ ...eligibility, max_long_leverage: "1.0000000000000000" }, "LONG"), false);
  assert.equal(marginSideEligible({ ...eligibility, max_short_leverage: "1.0000000000000000" }, "SHORT"), true);
});

test("marginSideEligible rejects missing eligibility and invalid tiers", () => {
  for (const side of ["LONG", "SHORT"] as const) {
    assert.equal(marginSideEligible(null, side), false);
    assert.equal(marginSideEligible(undefined, side), false);
    for (const invalid of ["", "invalid", "NaN", "Infinity", "1e1", "0", "-1.0"]) {
      assert.equal(marginSideEligible({ can_open: true, max_long_leverage: invalid, max_short_leverage: invalid }, side), false);
    }
  }
});

test("isIndefiniteMarginBlock recognizes UTC years from 9999 onward", () => {
  assert.equal(isIndefiniteMarginBlock("9999-12-31T23:59:59Z"), true);
  assert.equal(isIndefiniteMarginBlock("9999-01-01T00:00:00Z"), true);
  assert.equal(isIndefiniteMarginBlock("+010000-01-01T00:00:00Z"), true);
  assert.equal(isIndefiniteMarginBlock("2026-10-31T23:59:59Z"), false);
  assert.equal(isIndefiniteMarginBlock("9999-01-01T00:00:00+09:00"), false);
  assert.equal(isIndefiniteMarginBlock("9998-12-31T23:59:59-01:00"), true);
});

test("isIndefiniteMarginBlock rejects absent and invalid dates", () => {
  assert.equal(isIndefiniteMarginBlock(null), false);
  assert.equal(isIndefiniteMarginBlock(undefined), false);
  assert.equal(isIndefiniteMarginBlock(""), false);
  assert.equal(isIndefiniteMarginBlock("invalid"), false);
  assert.equal(isIndefiniteMarginBlock("9999-13-31T23:59:59Z"), false);
});

test("estimated return uses funded LONG margin and current SHORT collateral", () => {
  const long = { status: "OPEN", side: "LONG", equity: "125", collateral: "0", borrowed_credit: "200", leverage: "3" } as const;
  assert.equal(estimateMarginReturnPercent(long), "25");
  assert.equal(estimateMarginReturnPercent({ ...long, collateral: "25", equity: "150" }), "20");
  const short = { ...long, side: "SHORT", collateral: "100", equity: "75" } as const;
  assert.equal(estimateMarginReturnPercent(short), "-25");
  assert.equal(estimateMarginReturnPercent({ ...short, equity: "100" }), "0");
  assert.equal(estimateMarginReturnPercent({ ...short, equity: "-25" }), "-125");
  assert.equal(estimateMarginReturnPercent({ ...short, collateral: "0.0000000000000001", equity: "0.0000000000000002" }), "100");
});

test("estimated return is unavailable without a valid open-position basis", () => {
  const position = { status: "OPEN", side: "LONG", equity: "1", collateral: "0", borrowed_credit: "2", leverage: "3" } as const;
  assert.equal(estimateMarginReturnPercent({ ...position, status: "CLOSED" }), null);
  assert.equal(estimateMarginReturnPercent({ ...position, leverage: "1" }), null);
  assert.equal(estimateMarginReturnPercent({ ...position, borrowed_credit: "0" }), null);
  assert.equal(estimateMarginReturnPercent({ ...position, equity: "" }), null);
  assert.equal(estimateMarginReturnPercent({ ...position, side: "SHORT", collateral: "0" }), null);
  assert.equal(estimateMarginReturnPercent({ ...position, side: "SHORT", collateral: "-1" }), null);
});

test("leverage bounds use 0.1 steps without exceeding eligibility or allocating per step", () => {
  assert.deepEqual(getLeverageBounds("LONG", "1.5"), { min: 11, max: 15 });
  assert.equal(getLeverageBounds("LONG", "1.0"), null);
  assert.deepEqual(getLeverageBounds("SHORT", "1.0"), { min: 10, max: 10 });
  assert.deepEqual(getLeverageBounds("LONG", "1.59"), { min: 11, max: 15 });
  assert.equal(getLeverageBounds("SHORT", "0.9999999999999999"), null);
  assert.deepEqual(getLeverageBounds("SHORT", "214748364.7"), { min: 10, max: 2147483647 });
  for (const invalid of ["", "invalid", "NaN", "Infinity", "1e2", "9007199254740992"])
    assert.equal(getLeverageBounds("LONG", invalid), null);
});

test("validateCollateralAmount enforces positive decimal <= 16 decimals and balance check", () => {
  // Empty
  assert.match(validateCollateralAmount("") ?? "", /입력/);

  // Negative / Zero
  assert.match(validateCollateralAmount("0") ?? "", /0보다 큰 양수/);
  assert.match(validateCollateralAmount("-1.5") ?? "", /0보다 큰 양수/);

  // Decimal > 16 places
  assert.match(validateCollateralAmount("1.12345678901234567") ?? "", /최대 16자리/);

  // Valid 16 decimals
  assert.equal(validateCollateralAmount("1.1234567890123456", "100"), null);

  // Exceeding available credit
  assert.match(validateCollateralAmount("50.5", "50.0") ?? "", /Credit이 부족해요/);

  // Within available credit
  assert.equal(validateCollateralAmount("50.0", "50.0"), null);
  assert.equal(validateCollateralAmount("49.999", "50.0"), null);
});

test("validateLeverage checks bounds and 0.1 increment", () => {
  // Valid LONG
  assert.equal(validateLeverage("1.5", "LONG", "1.5"), null);
  assert.equal(validateLeverage("1.1", "LONG", "1.5"), null);

  // LONG <= 1.0 rejected
  assert.match(validateLeverage("1.0", "LONG", "1.5") ?? "", /1.0을 초과/);

  // Step violation (more than 1 decimal place)
  assert.match(validateLeverage("1.25", "LONG", "2.0") ?? "", /0.1 단위/);

  // Exceeding max leverage
  assert.match(validateLeverage("1.6", "LONG", "1.5") ?? "", /허용된 최대 레버리지/);

  // SHORT validation
  assert.equal(validateLeverage("1.0", "SHORT", "1.0"), null);
  assert.match(validateLeverage("0.9", "SHORT", "1.0") ?? "", /1.0 이상/);
  assert.match(validateLeverage("1.5", "SHORT", "1.0") ?? "", /허용된 최대 레버리지/);
  assert.match(validateLeverage("1.0", "SHORT", "0.9999999999999999") ?? "", /허용된 최대 레버리지/);
  assert.match(validateLeverage("1.1", "LONG", "invalid") ?? "", /허용된 최대 레버리지/);
});

test("validateReductionQuantity ensures quantity < position quantity and <= 8 decimals", () => {
  const positionQty = "10.000000";

  // Valid reduction
  assert.equal(validateReductionQuantity("5.000000", positionQty), null);
  assert.equal(validateReductionQuantity("9.999999", positionQty), null);

  // Equal to or greater than position quantity must be rejected (must use full closure instead)
  assert.match(validateReductionQuantity("10.000000", positionQty) ?? "", /엄격히 작아야/);
  assert.match(validateReductionQuantity("11", positionQty) ?? "", /엄격히 작아야/);

  // Invalid decimals (> 8)
  assert.match(validateReductionQuantity("1.123456789", positionQty) ?? "", /최대 8자리/);

  assert.equal(validateReductionQuantity("0.00000001", positionQty), null);

  // Non-positive
  assert.match(validateReductionQuantity("0", positionQty) ?? "", /0보다 큰 양수/);
});

test("marginErrorMessage translates margin-specific error codes", () => {
  const err1 = new ApiError(409, "MARGIN_NOT_ELIGIBLE", "margin eligibility not met");
  assert.equal(marginErrorMessage(err1), "마진 거래 자격(거래일 수 등)을 충족하지 않아요");

  const err2 = new ApiError(409, "MARGIN_BLOCKED", "blocked");
  assert.equal(marginErrorMessage(err2), "마진 포지션 생성이 제한되어 있어요");

  const err3 = new ApiError(503, "MARGIN_INTEREST_PENDING", "interest pending");
  assert.equal(marginErrorMessage(err3), "이자 정산 작업이 진행 중이에요. 잠시 후 다시 시도해주세요");

  const err4 = new ApiError(409, "MARGIN_BORROW_LIMIT", "limit exceeded");
  assert.equal(marginErrorMessage(err4), "차입 가능 한도를 초과했어요");

  const err5 = new ApiError(409, "MARGIN_LIQUIDITY", "liquidity");
  assert.equal(marginErrorMessage(err5), "정산 유동성이 부족하여 주문을 체결할 수 없어요");

  // Fallback to standard messages
  const err6 = new ApiError(409, "INSUFFICIENT_CREDIT", "insufficient credit");
  assert.equal(marginErrorMessage(err6), "Credit 잔액이 부족해요");
});

test("marginMaxCollateral keeps exact decimal strings from simulations and zero-fill errors", () => {
  assert.equal(marginMaxCollateral("12.3456789012345678"), "12.3456789012345678");
  assert.equal(marginMaxCollateral("12.34567890123456789"), null);
  assert.equal(marginMaxCollateral("0"), "0");
  assert.equal(marginMaxCollateral(undefined), null);
  assert.equal(marginMaxCollateral(10), null);
  assert.equal(marginMaxCollateral("-1"), null);
  const rejection = new ApiError(400, "INSUFFICIENT_CREDIT", "insufficient", "", { max_collateral: "7.5", field: "collateral" });
  assert.equal(marginMaxCollateral(rejection), "7.5");
  assert.equal(marginMaxCollateral(new ApiError(403, "MARGIN_BLOCKED", "blocked")), null);
});

test("marginPartialFillText describes clipped entries and settlements", () => {
  const base = { filled_quantity: "150", partially_filled: true, principal: "15", fee: "0.0015", total_debit: "0", net_proceeds: "0" };
  assert.equal(
    marginPartialFillText({ ...base, action: "OPEN", requested_collateral: "100", used_collateral: "10", unused_collateral: "90", limit_reasons: ["CREDIT_BALANCE", "SLIPPAGE"] }),
    "요청 담보 100 Credit 중 10 Credit 사용 · 제한: 가용 Credit·슬리피지",
  );
  assert.equal(
    marginPartialFillText({ ...base, action: "CLOSE", requested_quantity: "200", limit_reasons: ["UNKNOWN_REASON"] }),
    "요청 200주 중 150주 정산 · 제한: UNKNOWN_REASON",
  );
  assert.equal(
    marginPartialFillText({ ...base, action: "REDUCE", requested_quantity: "200", limit_reasons: [] }),
    "요청 200주 중 150주 정산",
  );
});

test("unknown margin reason tokens remain text, including inherited object keys", () => {
  for (const reason of ["UNKNOWN_REASON", "toString", "constructor", "__proto__"])
    assert.equal(marginLimitReasonLabel(reason), reason);
});
