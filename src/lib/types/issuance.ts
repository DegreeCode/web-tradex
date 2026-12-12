export interface IssuancePreview {
  requested_deposit: string;
  accepted: boolean;
  estimated_locked_shares: string;
  estimated_pool_shares: string;
  estimated_total_shares: string;
  price_before: string;
  price_after: string;
  price_dilution_ppm: number;
  supply_increase_ppm: number;
  rolling_24h_supply_increase_ppm: number;
  maximum_acceptable_deposit: string;
  /** Present only while the symbol's issuance cooldown is running. */
  cooldown_until?: string;
  reason?: string;
}

export interface Issuance {
  issuance_id: string;
  symbol: string;
  deposit_credit: string;
  price_before: string;
  price_after: string;
  price_dilution_ppm: number;
  goal_price_before: string;
  goal_price_after: string;
  locked_shares_issued: string;
  pool_shares_issued: string;
  total_shares_issued: string;
  total_supply_before: string;
  total_supply_after: string;
  rolling_24h_supply_increase_ppm: number;
  forced: boolean;
  issued_at: string;
}

export interface ManagerRequest {
  request_id: string;
  symbol: string;
  target_user_id: string;
  status: string;
  reason: string;
  created_at: string;
  responded_at?: string;
}

export interface ListingRequest {
  icon_url?: string;
  symbol: string;
  name: string;
  description: string;
  tags: string[];
  deposit_credit: string;
  /** Share of supply locked to the lister; omitted to use the server default. */
  locked_supply_ppm?: number;
}
