import type { MarginCreateRequest, MarginAddCollateralRequest, MarginReductionRequest } from "./contracts";
import { normalizeDecimalInput } from "../format";

/** Use these bodies for both simulations and mutations. */
export function buildMarginCreateRequest(input: MarginCreateRequest): MarginCreateRequest {
  const leverage = normalizeDecimalInput(input.leverage, 1);
  return {
    ...input,
    collateral: normalizeDecimalInput(input.collateral, 16),
    // The backend requires exactly one fractional digit for leverage.
    leverage: leverage.includes(".") ? leverage : `${leverage}.0`,
  };
}

export function buildMarginCollateralRequest(input: MarginAddCollateralRequest): MarginAddCollateralRequest {
  return { ...input, amount: normalizeDecimalInput(input.amount, 16) };
}

export function buildMarginReductionRequest(input: MarginReductionRequest): MarginReductionRequest {
  return { ...input, quantity: normalizeDecimalInput(input.quantity, 8) };
}
