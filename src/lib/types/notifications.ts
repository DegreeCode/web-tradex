export interface Notification {
  notification_id: string;
  kind: string;
  title: string;
  body: string;
  version: number;
  pinned: boolean;
  read: boolean;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
}
