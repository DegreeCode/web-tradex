import type { PortLike, HubMessage, ClientMessage } from "../ws-protocol";
import type { StreamSocket, WsKind, SocketHooks } from "./contracts";

export type ClientPort = PortLike<HubMessage, ClientMessage>;

export interface SharedConnection {
  port: ClientPort;
  /** Registers for the worker failing to start. */
  onError(handler: () => void): void;
}

/** The part of TradexSocket a tab falls back to. */
export type DirectSocket = StreamSocket & { close(): void };

export interface SharedSocketsOptions {
  connect: () => SharedConnection;
  createSocket?: (kind: WsKind, hooks: SocketHooks) => DirectSocket;
  requestTicket?: () => Promise<string>;
  onSessionExpired?: () => void;
}
