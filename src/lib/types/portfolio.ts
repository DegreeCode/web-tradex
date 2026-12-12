export interface Position {
  symbol: string;
  name: string;
  available_quantity: string;
  locked_quantity: string;
  total_quantity: string;
  average_cost_basis: string;
  cost_basis: string;
  realized_pnl: string;
}

export interface Portfolio {
  account_id: string;
  available_credit: string;
  locked_credit: string;
  total_credit: string;
  positions: Position[];
  updated_at: string;
}

interface NavAccount {
  account_id: string;
  available_credit: string;
  locked_credit: string;
  total_credit: string;
  available_asset_value: string;
  locked_asset_value: string;
  asset_value: string;
  margin_adjustment: string;
  total_value: string;
}

export interface Nav {
  user_id: string;
  available_credit: string;
  locked_credit: string;
  total_credit: string;
  available_asset_value: string;
  locked_asset_value: string;
  asset_value: string;
  margin_adjustment: string;
  total_value: string;
  accounts: NavAccount[];
  updated_at: string;
}

export interface NavPoint {
  timestamp: string;
  value: string;
}

export type NavRange = "1d" | "1w" | "1mo" | "3mo" | "6mo" | "1y" | "5y" | "all";
