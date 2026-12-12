import type { PageInfo } from "./page";

export type InquiryCategory = "ACCOUNT" | "TRADE" | "TRANSFER" | "LISTING" | "SECURITY" | "OTHER";

export type InquiryStatus = "WAITING_ADMIN" | "WAITING_USER" | "RESOLVED" | "CLOSED";

export interface Inquiry {
  ticket: string;
  user_id: string;
  category: InquiryCategory;
  subject: string;
  status: InquiryStatus;
  created_at: string;
  updated_at: string;
}

export interface InquiryMessage {
  id: string;
  ticket: string;
  author_user_id?: string;
  author_acl: string;
  body: string;
  created_at: string;
}

export interface InquiryDetail extends Inquiry {
  messages: InquiryMessage[];
  messages_page?: PageInfo;
}
