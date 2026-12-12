export type OrderSide = "BUY" | "SELL";

type OrderType = "MARKET" | "TRIGGER";

export type OrderStatus =
  | "FILLED"
  | "PARTIALLY_FILLED"
  | "REJECTED"
  | "PENDING"
  | "ACTIVATED"
  | "CANCELED"
  | "EXPIRED"
  | "FAILED";

type FutureOrderToken = string & Record<never, never>;

export interface Order {
  order_id: string;
  symbol: string;
  account_id: string;
  side: OrderSide;
  order_type: OrderType;
  status: OrderStatus;
  requested_credit?: string;
  requested_quantity?: string;
  filled_quantity: string;
  principal: string;
  fee: string;
  average_price: string;
  trigger_condition?: "GTE" | "LTE";
  trigger_price?: string;
  slippage_reference_price?: string;
  max_credit_amount?: string;
  fee_ppm?: number;
  revision?: number;
  on_partial_fill?: "TERMINATE" | "KEEP" | FutureOrderToken;
  on_slippage_exceeded?: "FAIL" | "RETRY" | FutureOrderToken;
  slippage_ppm?: number;
  fill_count?: number;
  activation_count?: number;
  remaining_quantity?: string;
  remaining_credit?: string;
  held_credit?: string;
  held_quantity?: string;
  hold_scope?: "ORDER" | "GROUP" | "NONE" | FutureOrderToken;
  group_id?: string;
  group_role?: "ENTRY" | "TAKE_PROFIT" | "STOP_LOSS" | FutureOrderToken;
  parent_group_id?: string;
  wait_reason?: "PARTIAL_FILL" | "SLIPPAGE_EXCEEDED" | FutureOrderToken;
  terminal_reason?: string;
  trailing_ppm?: number;
  trailing_watermark_price?: string;
  margin_position_id?: string;
  margin_side?: "LONG" | "SHORT";
  reduce_only?: boolean;
  fee_mode?: string;
  warnings?: OrderWarning[];
  expires_at?: string;
  created_at: string;
}

export interface OrderRequest {
  account_id?: string;
  symbol: string;
  order_type?: OrderType | "";
  side: OrderSide;
  credit_amount?: string;
  quantity?: string;
  trigger_condition?: "GTE" | "LTE";
  trigger_price?: string;
  expires_at?: string;
  slippage_ppm?: number;
  slippage_reference_price?: string;
  on_partial_fill?: "TERMINATE" | "KEEP";
  on_slippage_exceeded?: "FAIL" | "RETRY";
  trailing_ppm?: number;
  margin_position_id?: string;
  bracket?: BracketRequest;
}

export interface OrderWarning {
  code: string;
  estimated_liquidation_price: string | null;
  estimate_status: "AVAILABLE" | "UNAVAILABLE";
  evaluated_at: string;
}

export interface TriggerPolicy {
  slippage_ppm?: number;
  on_partial_fill?: "TERMINATE" | "KEEP";
  on_slippage_exceeded?: "FAIL" | "RETRY";
}

interface BracketRequest extends TriggerPolicy {
  take_profit_price: string;
  stop_loss_price: string;
}

export interface OrderGroupRequest {
  group_type: "OCO";
  account_id?: string;
  symbol: string;
  margin_position_id?: string;
  quantity: string;
  expires_at?: string;
  take_profit: TriggerPolicy & { trigger_price: string };
  stop_loss: TriggerPolicy & ({ trigger_price: string } | { trailing_ppm: number });
}

export interface OrderGroup {
  group_id: string;
  group_type: "OCO" | "BRACKET";
  state: "ACTIVE" | "CLAIMED" | "CLOSED";
  account_id: string;
  symbol: string;
  revision: number;
  created_at: string;
  orders: Order[];
  parent_group_id?: string;
  source_trade_id?: string;
  winner_order_id?: string;
  terminal_reason?: string;
  margin_position_id?: string;
  margin_side?: "LONG" | "SHORT";
  warnings?: OrderWarning[];
}

export interface OrderAmendment {
  expected_revision?: number;
  trigger_price?: string;
  trailing_ppm?: number;
  quantity?: string;
  credit_amount?: string;
  expires_at?: string | null;
  slippage_ppm?: number;
}

export type OrderSimulationRequest = Pick<
  OrderRequest,
  "account_id" | "symbol" | "side" | "credit_amount" | "quantity" | "slippage_ppm" | "slippage_reference_price"
> & { order_type: "MARKET" };

export interface OrderSimulation {
  symbol: string;
  side: OrderSide;
  order_type: "MARKET";
  requested_credit?: string;
  requested_quantity?: string;
  filled_quantity: string;
  average_price: string;
  principal: string;
  fee: string;
  total_debit: string;
  net_proceeds: string;
  curve_price_before: string;
  curve_price_after: string;
  price_change_percent: string;
  fee_ppm: number;
  slippage_ppm: number;
  partially_filled: boolean;
  limit_reasons: string[];
  as_of: string;
}

export interface Trade {
  trade_id: string;
  symbol: string;
  side: OrderSide;
  price: string;
  quantity: string;
  credit: string;
  fee: string;
  timestamp: string;
  sequence: number;
}
