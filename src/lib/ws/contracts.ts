import type { WsFrame } from "../types";

export type WsKind = "public" | "private";

export type WsStatus = "connecting" | "open" | "closed";

export type FrameHandler = (frame: WsFrame) => void;

export type StatusHandler = (status: WsStatus) => void;

export type GapHandler = (stream: string) => void;

/** What the stream hooks need from a socket, whether it is this tab's own or shared. */
export interface StreamSocket {
  getStatus(): WsStatus;
  onFrame(handler: FrameHandler): () => void;
  onStatus(handler: StatusHandler): () => void;
  onGap(handler: GapHandler): () => void;
  subscribe(channel: string): void;
  unsubscribe(channel: string): void;
  resubscribe(channel: string): void;
  retain(): () => void;
}

export interface SocketHooks {
  /** Issues a private ticket; a worker has no cookies to send the CSRF token from. */
  fetchTicket?: () => Promise<string>;
  /** An authenticated transport was rejected. */
  onAuthFailure?: () => void;
}
