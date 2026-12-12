import type { LucideIcon } from "lucide-react";

export type NotificationTone = "info" | "success" | "warning" | "danger" | "neutral";

export interface NotificationPresentation {
  title: string;
  body: string;
  label: string;
  symbol?: string;
  icon: LucideIcon;
  tone: NotificationTone;
}

export interface ParsedNotificationBody {
  eventKey?: string;
  symbol?: string;
  reason?: string;
  count?: number;
}

export interface NotificationEventConfig {
  title: string;
  label: string;
  /** Builds the sentence with the symbol woven in, so it never reads "X에서 …". */
  body: (symbol?: string) => string;
  icon: LucideIcon;
  tone: NotificationTone;
}

/** "AAA.M 종목의" / "종목의" style prefixes for symbol-aware sentences. */
export const symbolOf = (symbol: string | undefined, noun = "종목") => (symbol ? `${symbol} ${noun}` : noun);

export const symbolPrefix = (symbol: string | undefined) => (symbol ? `${symbol} ` : "");
