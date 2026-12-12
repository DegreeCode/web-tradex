export interface WsFrame<T = unknown> {
  type: "snapshot" | "update" | "pong" | "error";
  stream?: string;
  version?: number;
  seq?: number;
  event?: string;
  data?: T;
  code?: string;
}
