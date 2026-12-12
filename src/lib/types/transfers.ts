export type TransferStatus = "PENDING" | "REJECTED" | "CANCELED" | "EXPIRED" | "COMPLETED";

export interface Transfer {
  transfer_id: string;
  asset: "CREDIT" | "STOCK";
  status: TransferStatus;
  deadline: string;
  created_at: string;
  sender_user_id?: string;
  sender_account_id?: string;
  recipient_user_id?: string;
  recipient_account_id?: string;
  symbol?: string;
  amount?: string;
  quantity?: string;
  fee_credit: string;
  approval_mode: "MANUAL" | "AUTO" | "NONE";
  recipient_accepted: boolean;
  admin_approved: boolean;
}

export interface TransferRequest {
  account_id?: string;
  recipient_account_id: string;
  asset: "CREDIT" | "STOCK";
  amount?: string;
  symbol?: string;
  quantity?: string;
}
