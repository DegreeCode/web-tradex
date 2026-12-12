export type LinkedPermission = "READ" | "TRADE" | "TRANSFER" | "MARGIN";

/** What a device-linked (LINKED) session may do, as the server reports it. */
export interface SessionScope {
  name: string;
  permissions: LinkedPermission[];
  account_ids: string[];
  network_bound: boolean;
  idle_timeout_minutes: number;
  expires_at: string;
}

export interface User {
  user_id: string;
  username: string;
  role: string;
  status: string;
  created_at: string;
  /** NORMAL, RECOVERY or LINKED; older servers omit it. */
  session_type?: string;
  /** Present only for a LINKED session. */
  scope?: SessionScope | null;
}

export interface Account {
  account_id: string;
  is_primary: boolean;
  available_credit: string;
  locked_credit: string;
  total_credit: string;
  created_at: string;
}

export interface SessionInfo {
  session_id: string;
  /** "NORMAL"/"RECOVERY" for full sessions; the scope object for a LINKED one. */
  scope: string | SessionScope;
  session_type?: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface SessionList {
  sessions: SessionInfo[];
  next_cursor: string | null;
}

export interface Passkey {
  passkey_id: string;
  created_at: string;
  last_used_at?: string;
}
