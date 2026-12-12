import { type TicketError, WS_PROTOCOL_VERSION, type HubMessage, type ClientMessage } from "../ws-protocol";
import { ApiError, markSessionExpired } from "../api";
import type { WsKind, StreamSocket } from "./contracts";
import { TradexSocket, requestWsTicket } from "./transport";
import { SocketProxy } from "./socket-proxy";
import type { SharedSocketsOptions, ClientPort, SharedConnection } from "./shared-types";
import { DirectBackend } from "./direct-backend";

// Kept above the hub's port timeout even when a hidden tab's timers run only
// once a minute.
export const HEARTBEAT_MS = 15_000;

// A worker that leaves a ping unanswered this long while the tab runs is gone.
const PONG_TIMEOUT_MS = 20_000;

// Loading the worker script can be slow on a poor connection.
export const WELCOME_TIMEOUT_MS = 15_000;

function ticketError(error: unknown): TicketError {
  if (error instanceof ApiError) {
    return { status: error.status, code: error.code, message: error.message, details: error.details };
  }
  return { status: 0, code: "NETWORK_ERROR", message: "네트워크에 연결하지 못했어요" };
}

function pageVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

/**
 * The tab side of the shared worker: hands the hooks per-kind sockets whose
 * subscriptions run over one worker-owned connection for every tab. When the
 * worker can't start or speaks another protocol version, this tab opens its
 * own connections instead.
 */
export class SharedSockets {
  private readonly proxies: Record<WsKind, SocketProxy>;
  private readonly connect: SharedSocketsOptions["connect"];
  private readonly createSocket: NonNullable<SharedSocketsOptions["createSocket"]>;
  private readonly requestTicket: () => Promise<string>;
  private readonly onSessionExpired: () => void;
  private port: ClientPort | null = null;
  private direct: DirectBackend | null = null;
  private welcomed = false;
  private privateGeneration: number | null = null;
  private resetId = 0;
  private privateSuspended = false;
  private welcomeTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private lastTickAt: number | null = null;
  private awaitingPongSince: number | null = null;
  private readonly removeListeners: () => void;

  constructor(options: SharedSocketsOptions) {
    this.connect = options.connect;
    this.createSocket = options.createSocket ?? ((kind, hooks) => new TradexSocket(kind, hooks));
    this.requestTicket = options.requestTicket ?? requestWsTicket;
    this.onSessionExpired = options.onSessionExpired ?? markSessionExpired;
    this.proxies = { public: new SocketProxy("public", this), private: new SocketProxy("private", this) };
    this.open();
    if (!this.direct) this.heartbeat = setInterval(() => this.tick(), HEARTBEAT_MS);
    this.removeListeners = this.listen();
  }

  socket(kind: WsKind): StreamSocket {
    return this.proxies[kind];
  }

  /** Whether frames come from the worker rather than this tab's own connections. */
  get shared(): boolean {
    return this.direct === null;
  }

  /** Drops the private connection of a session that ended; holders reconnect with a new ticket. */
  resetPrivate(): void {
    this.privateSuspended = true;
    this.proxies.private.suspendDelivery();
    if (this.direct) {
      this.direct.resetPrivate();
      this.privateSuspended = false;
      this.proxies.private.resumeDelivery();
    } else {
      this.proxies.private.setStatus("closed");
      this.resetId += 1;
      this.send({ op: "reset-private", resetId: this.resetId });
    }
  }

  dispose(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.removeListeners();
    this.closePort();
    this.direct?.dispose();
  }

  subscribe(channel: string): void {
    if (this.direct) this.direct.subscribe(channel);
    else this.send({ op: "subscribe", channel });
  }

  unsubscribe(channel: string): void {
    if (this.direct) this.direct.unsubscribe(channel);
    else this.send({ op: "unsubscribe", channel });
  }

  resubscribe(channel: string): void {
    if (this.direct) this.direct.resubscribe(channel);
    else this.send({ op: "resubscribe", channel });
  }

  retain(): void {
    if (this.direct) this.direct.retain();
    else this.send({ op: "retain" });
  }

  release(): void {
    if (this.direct) this.direct.release();
    else this.send({ op: "release" });
  }

  private open(): void {
    let connection: SharedConnection;
    try {
      connection = this.connect();
    } catch {
      this.fallBack();
      return;
    }
    const port = connection.port;
    this.port = port;
    connection.onError(() => {
      if (this.port === port) this.fallBack();
    });
    port.onmessage = (event) => {
      if (this.port === port) this.receive(event.data);
    };
    this.introduce();
  }

  /** Tells the worker who this tab is and everything it is holding. */
  private introduce(): void {
    const port = this.port;
    if (!port) return;
    this.welcomed = false;
    this.privateGeneration = null;
    this.awaitingPongSince = null;
    this.welcomeTimer = setTimeout(() => {
      if (this.port === port && !this.welcomed) this.fallBack();
    }, WELCOME_TIMEOUT_MS);
    this.send({ op: "hello", version: WS_PROTOCOL_VERSION, visible: pageVisible() });
    if (this.privateSuspended) this.send({ op: "reset-private", resetId: this.resetId });
    for (const channel of this.proxies.public.channels.keys()) this.send({ op: "subscribe", channel });
    if (this.proxies.private.retains > 0) this.send({ op: "retain" });
  }

  private receive(message: HubMessage): void {
    if (("kind" in message && message.kind === "private") ||
        message.type === "session-expired" || message.type === "ticket-request") {
      if (this.privateSuspended || message.generation !== this.privateGeneration) return;
    }
    switch (message.type) {
      case "welcome":
        this.welcomed = true;
        this.clearWelcomeTimer();
        this.proxies.public.setStatus(message.status.public);
        this.privateGeneration = message.generation;
        if (!this.privateSuspended) this.proxies.private.setStatus(message.status.private);
        break;
      case "private-reset":
        if (this.privateGeneration !== null && message.generation < this.privateGeneration) break;
        this.privateGeneration = message.generation;
        if (message.resetId === this.resetId) this.privateSuspended = false;
        this.proxies.private.suspendDelivery();
        this.proxies.private.setStatus("closed");
        if (!this.privateSuspended) this.proxies.private.resumeDelivery();
        break;
      case "incompatible":
        this.fallBack();
        break;
      case "frame":
        this.proxies[message.kind].emitFrame(message.frame);
        break;
      case "status":
        this.proxies[message.kind].setStatus(message.status);
        break;
      case "gap":
        this.proxies[message.kind].emitGap(message.stream);
        break;
      case "ticket-request":
        void this.issueTicket(message.id);
        break;
      case "session-expired":
        this.onSessionExpired();
        break;
      case "pong":
        this.awaitingPongSince = null;
        break;
      case "resync":
        // A worker that forgot a frozen tab replies to every queued message
        // with resync until it sees our hello. Reconcile this burst just once.
        if (!this.welcomed) break;
        this.markMissed();
        this.introduce();
        break;
    }
  }

  private async issueTicket(id: number): Promise<void> {
    const port = this.port;
    const generation = this.privateGeneration;
    try {
      const ticket = await this.requestTicket();
      if (this.port === port && this.privateGeneration === generation && !this.privateSuspended) this.send({ op: "ticket-result", id, ticket });
    } catch (error) {
      if (this.port === port && this.privateGeneration === generation && !this.privateSuspended) this.send({ op: "ticket-result", id, error: ticketError(error) });
    }
  }

  /**
   * Frames may have been lost: report closed streams and gaps so every hook
   * reconciles now and again once its stream is open.
   */
  private markMissed(): void {
    for (const kind of ["public", "private"] as const) {
      this.proxies[kind].setStatus("closed");
      this.proxies[kind].emitGap(kind);
    }
  }

  private fallBack(): void {
    if (this.direct) return;
    if (this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
    const missed = this.welcomed;
    this.closePort();
    if (missed) this.markMissed();
    const direct = new DirectBackend(this.proxies, this.createSocket, {
      fetchTicket: this.requestTicket,
      onAuthFailure: this.onSessionExpired,
    });
    this.direct = direct;
    this.privateSuspended = false;
    this.proxies.private.resumeDelivery();
    for (const channel of this.proxies.public.channels.keys()) direct.subscribe(channel);
    if (this.proxies.private.retains > 0) direct.retain();
  }

  /** Starts over with a fresh worker connection. */
  private reconnect(): void {
    if (this.direct) return;
    this.closePort();
    this.markMissed();
    this.open();
  }

  private tick(): void {
    if (this.direct || !this.port) return;
    const now = Date.now();
    // A tick far behind schedule means the tab was frozen, not that the
    // worker stopped answering; its ping is judged from this tick on.
    const resumed = this.lastTickAt !== null && now - this.lastTickAt > HEARTBEAT_MS * 3;
    this.lastTickAt = now;
    if (resumed) this.awaitingPongSince = null;
    if (this.awaitingPongSince !== null && now - this.awaitingPongSince > PONG_TIMEOUT_MS && pageVisible()) {
      this.reconnect();
      return;
    }
    this.send({ op: "ping" });
    this.awaitingPongSince ??= now;
  }

  private listen(): () => void {
    if (typeof window === "undefined" || typeof document === "undefined") return () => {};
    const onVisibility = () => {
      const visible = pageVisible();
      this.send({ op: "visibility", visible });
      if (visible) this.tick();
    };
    const onPageHide = () => this.closePort();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) this.reconnect();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }

  private closePort(): void {
    this.clearWelcomeTimer();
    const port = this.port;
    if (!port) return;
    this.send({ op: "bye" });
    this.port = null;
    port.onmessage = null;
    try {
      port.close();
    } catch {
      /* already closed */
    }
  }

  private clearWelcomeTimer(): void {
    if (!this.welcomeTimer) return;
    clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
  }

  private send(message: ClientMessage): void {
    try {
      this.port?.postMessage(message);
    } catch {
      // The heartbeat notices a worker that went away.
    }
  }
}
