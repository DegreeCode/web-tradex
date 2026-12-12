"use client";

export type {
  MarginSide,
  MarginStatus,
  MarginEligibility,
  MarginPosition,
  MarginExecution,
  MarginPositionsData,
  MarginCreateRequest,
  MarginAddCollateralRequest,
  MarginReductionRequest,
  MarginClosureRequest,
  MarginSimulation,
} from "./margin/contracts";
export {
  marginSideEligible,
  isIndefiniteMarginBlock,
  isMarginRiskAtOrBelow,
  marginRiskLevel,
  estimateMarginReturnPercent,
  getLeverageBounds,
  validateCollateralAmount,
  validateLeverage,
  validateReductionQuantity,
  isActiveMarginPosition,
  summarizeMarginPositions,
} from "./margin/rules";
export type { MarginRiskLevel } from "./margin/rules";
export {
  buildMarginCreateRequest,
  buildMarginCollateralRequest,
  buildMarginReductionRequest,
} from "./margin/requests";
export {
  marginLimitReasonLabel,
  marginPartialFillText,
  marginMaxCollateral,
  marginErrorMessage,
} from "./margin/messages";
export {
  invalidateMarginQueries,
  marginPositionsQueryOptions,
  marginPositionQueryOptions,
} from "./margin/queries";
export {
  useMarginPositions,
  useMarginPosition,
  useMarginSimulation,
  useCreateMarginPosition,
  useAddMarginCollateral,
  useReduceMarginPosition,
  useCloseMarginPosition,
} from "./margin/hooks";
