export type MarginSide = "LONG" | "SHORT";

export type MarginStatus =
  | "OPEN"
  | "LIQUIDATING"
  | "CUSTODY"
  | "CLOSED"
  | "LIQUIDATED"
  | "DELISTED";

export interface MarginEligibility {
  valid_trading_days: number;
  max_long_leverage: string;
  max_short_leverage: string;
  strikes: number;
  manual_blocked: boolean;
  blocked_until: string | null;
  can_open: boolean;
}

export interface MarginPosition {
  /** Only on the response of the entry/reduction/closure that produced it. */
  execution?: MarginExecution;
  position_id: string;
  account_id: string;
  symbol: string;
  side: MarginSide;
  status: MarginStatus;
  quantity: string;
  leverage: string;
  borrowed_credit: string;
  collateral: string;
  locked_proceeds: string;
  prepaid_interest: string;
  unpaid_interest: string;
  refundable_interest: string;
  debt_value: string;
  equity: string;
  risk_ratio_ppm: number | null;
  realized_pnl: string;
  settled_payout: string;
  next_interest_at: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export type MarginLimitReason =
  | "BORROW_LIMIT"
  | "SLIPPAGE"
  | "POOL_INVENTORY"
  | "CREDIT_BALANCE"
  | "POOL_CREDIT"
  | "RISK_LIMIT"
  | "NUMERIC_LIMIT";

/** Actual (or simulated) fill of one margin request; the server may clip it to what is executable. */
export interface MarginExecution {
  action: "OPEN" | "REDUCE" | "CLOSE";
  // OPEN only.
  requested_collateral?: string;
  used_collateral?: string;
  unused_collateral?: string;
  // REDUCE / CLOSE only.
  requested_quantity?: string;
  filled_quantity: string;
  partially_filled: boolean;
  limit_reasons: string[];
  principal: string;
  fee: string;
  total_debit: string;
  net_proceeds: string;
}

interface MarginPositionsPage {
  next_cursor: string | null;
  has_more: boolean;
}

export interface MarginPositionsData {
  positions: MarginPosition[];
  page: MarginPositionsPage;
  eligibility: MarginEligibility;
}

export interface MarginCreateRequest {
  account_id?: string;
  symbol: string;
  side: MarginSide;
  collateral: string;
  leverage: string;
  slippage_ppm?: number;
  slippage_reference_price?: string;
}

export interface MarginAddCollateralRequest {
  amount: string;
}

export interface MarginReductionRequest {
  quantity: string;
  slippage_ppm?: number;
  slippage_reference_price?: string;
}

export interface MarginClosureRequest {
  slippage_ppm?: number;
  slippage_reference_price?: string;
}

export interface MarginSimulation {
  execution?: MarginExecution;
  /** Entry simulation only: the largest collateral executable right now, not capped by the request. */
  max_collateral?: string;
  action: "OPEN" | "REDUCE" | "CLOSE";
  account_id: string;
  symbol: string;
  side: MarginSide;
  trade_side: "BUY" | "SELL";
  quantity: string;
  remaining_quantity: string;
  average_price: string;
  principal: string;
  fee: string;
  total_debit: string;
  net_proceeds: string;
  borrowed_credit_after: string;
  cash_collateral_after: string;
  locked_proceeds_after: string;
  interest_prepaid: string;
  interest_paid: string;
  interest_refund: string;
  interest_waived: string;
  realized_pnl: string;
  equity_after: string;
  risk_ratio_ppm_after: number | null;
  curve_price_before: string;
  curve_price_after: string;
  price_change_percent: string;
  as_of: string;
}
