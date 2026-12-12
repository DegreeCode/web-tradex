import type { DirectSocket, SharedSocketsOptions } from "./shared-types";
import type { WsKind, SocketHooks } from "./contracts";
import type { SocketProxy } from "./socket-proxy";

/** This tab's own connections, used when the shared worker can't be. */
export class DirectBackend {
  private readonly publicSocket: DirectSocket;
  private privateSocket: DirectSocket;
  private readonly unwire: Record<WsKind, () => void> = { public: () => {}, private: () => {} };
  private privateRelease: (() => void) | null = null;

  constructor(
    private readonly proxies: Record<WsKind, SocketProxy>,
    private readonly createSocket: NonNullable<SharedSocketsOptions["createSocket"]>,
    private readonly privateHooks: SocketHooks,
  ) {
    this.publicSocket = this.open("public");
    this.privateSocket = this.open("private");
  }

  subscribe(channel: string): void {
    this.publicSocket.subscribe(channel);
  }

  unsubscribe(channel: string): void {
    this.publicSocket.unsubscribe(channel);
  }

  resubscribe(channel: string): void {
    this.publicSocket.resubscribe(channel);
  }

  retain(): void {
    this.privateRelease ??= this.privateSocket.retain();
  }

  release(): void {
    this.privateRelease?.();
    this.privateRelease = null;
  }

  resetPrivate(): void {
    const held = this.privateRelease !== null;
    this.unwire.private();
    this.privateSocket.close();
    this.privateRelease = null;
    this.privateSocket = this.open("private");
    if (held) this.retain();
  }

  dispose(): void {
    this.unwire.public();
    this.unwire.private();
    this.publicSocket.close();
    this.privateSocket.close();
  }

  private open(kind: WsKind): DirectSocket {
    let active = true;
    const hooks = kind === "private" ? {
      ...this.privateHooks,
      onAuthFailure: () => { if (active) this.privateHooks.onAuthFailure?.(); },
    } : {};
    const socket = this.createSocket(kind, hooks);
    const proxy = this.proxies[kind];
    const offFrame = socket.onFrame((frame) => { if (active) proxy.emitFrame(frame); });
    const offStatus = socket.onStatus((status) => { if (active) proxy.setStatus(status); });
    const offGap = socket.onGap((stream) => { if (active) proxy.emitGap(stream); });
    this.unwire[kind] = () => {
      active = false;
      offFrame();
      offStatus();
      offGap();
    };
    proxy.setStatus(socket.getStatus());
    return socket;
  }
}
