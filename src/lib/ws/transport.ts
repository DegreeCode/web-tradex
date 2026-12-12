import { SocketListeners } from "./listeners";
import { postData, API_BASE_URL, ApiError, markSessionExpired } from "../api";
import type {
  WsKind,
  StreamSocket,
  SocketHooks,
  FrameHandler,
  StatusHandler,
  GapHandler,
  WsStatus,
} from "./contracts";
import {
  type WireFrame,
  hasUnsafeProtocolInteger,
  isWsFrame,
} from "./frames";
import { SocketSequences } from "./sequences";

const MAX_BACKOFF_MS = 30_000;
const SUBSCRIPTION_WINDOW_MS = 60_000;

/** Issues a one-time private websocket ticket over REST. */
export async function requestWsTicket(): Promise<string> {
  const response = await postData<{ ticket: string; expires_at: string; path: string }>(
    "/api/v1/me/ws-tickets",
    {},
  );
  if (!response || typeof response.ticket !== "string" || response.ticket.length === 0) {
    throw new Error("Invalid private websocket ticket response");
  }
  return response.ticket;
}

function socketUrl(kind: WsKind): string {
  return `${API_BASE_URL.replace(/^http/, "ws")}/ws/v1/${kind}`;
}

export class TradexSocket implements StreamSocket {
  private readonly kind: WsKind;
  private readonly hooks: SocketHooks;
  private socket: WebSocket | null = null;
  private readonly channels = new Map<string, number>();
  private readonly frameHandlers = new SocketListeners<FrameHandler>();
  private readonly statusHandlers = new SocketListeners<StatusHandler>();
  private readonly gapHandlers = new SocketListeners<GapHandler>();
  private readonly sequences: SocketSequences;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private connectPromise: Promise<void> | null = null;
  private generation = 0;
  private privateConsumers = 0;
  private stopped = false;
  private gapClosedSocket = false;
  private status: WsStatus = "closed";

  constructor(kind: WsKind, hooks: SocketHooks = {}) {
    this.kind = kind;
    this.sequences = new SocketSequences(kind, () => this.handleGap());
    this.hooks = hooks;
  }

  getStatus(): WsStatus {
    return this.status;
  }

  onFrame(handler: FrameHandler): () => void {
    return this.frameHandlers.subscribe(handler);
  }

  onStatus(handler: StatusHandler): () => void {
    return this.statusHandlers.subscribe(handler);
  }

  onGap(handler: GapHandler): () => void {
    return this.gapHandlers.subscribe(handler);
  }

  /** Retain a private connection until the last authenticated consumer leaves. */
  retain(): () => void {
    if (this.kind !== "private") return () => {};
    this.privateConsumers += 1;
    this.connect();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.privateConsumers = Math.max(0, this.privateConsumers - 1);
      if (this.privateConsumers === 0) this.close();
    };
  }

  connect(): void {
    if (typeof WebSocket === "undefined") return;
    this.stopped = false;
    // A closing connection still owns its close callback and reconnect timer.
    if (this.socket) return;
    if (this.connectPromise || this.timer) return;
    this.connectPromise = this.openConnection(this.generation).finally(() => {
      this.connectPromise = null;
      // A consumer can leave and return before the previous connection settles.
      // Resume that demand without bypassing failed-connection backoff.
      if (!this.stopped && !this.socket && !this.timer &&
          (this.kind === "public" ? this.channels.size > 0 : this.privateConsumers > 0)) {
        this.connect();
      }
    });
  }

  private async openConnection(generation: number): Promise<void> {
    this.setStatus("connecting");
    let ticket: string | undefined;
    if (this.kind === "private") {
      try {
        ticket = await (this.hooks.fetchTicket ?? requestWsTicket)();
      } catch (error) {
        if (this.stopped || generation !== this.generation) return;
        if (isAuthenticationError(error)) {
          this.handleAuthenticationFailure();
          return;
        }
        // A session the server won't give a ticket to is refused on every
        // attempt; stay closed until the next retain so the private queries
        // poll REST instead.
        if (error instanceof ApiError && error.code === "SESSION_SCOPE_FORBIDDEN") {
          this.stopped = true;
          this.setStatus("closed");
          return;
        }
        this.setStatus("closed");
        this.scheduleReconnect();
        return;
      }
    }

    if (this.stopped || generation !== this.generation) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(socketUrl(this.kind));
    } catch {
      this.setStatus("closed");
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    let retryAfterMs = 0;

    socket.onopen = () => {
      if (this.socket !== socket) return;
      if (this.kind === "private") {
        // The ticket is kept only in this closure and is never put in the URL,
        // headers, logs, or any other client-visible protocol field.
        this.send({ op: "auth", ticket });
        // The server reads application commands only after consuming the ticket.
        // Its pong confirms authentication even when the account has no events.
        this.send({ op: "ping" });
      } else {
        for (const channel of this.channels.keys()) this.send({ op: "subscribe", channel });
      }
      if (this.kind === "public") this.setStatus("open");
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return;
      let frame: WireFrame;
      const raw = String(event.data);
      try {
        if (hasUnsafeProtocolInteger(raw)) throw new Error("unsafe websocket sequence");
        const parsed: unknown = JSON.parse(raw);
        if (!isWsFrame(parsed)) throw new Error("invalid websocket frame");
        frame = parsed;
      } catch {
        this.handleGap();
        return;
      }
      // Unsubscribe acknowledgements can race with already queued updates.
      // They must not reset the sequences of channels still in use.
      if (this.kind === "public" && frame.stream && !this.channels.has(frame.stream)) return;
      const assembled = this.sequences.assembleSnapshot(frame);
      if (!assembled) return;
      frame = assembled;
      if (this.kind === "public" && frame.type === "error" && frame.code === "RATE_LIMITED") {
        // Core rejects the command without naming the channel or closing the
        // connection. Reconcile over REST and wait out the subscription window
        // before restoring the set of channels still in demand.
        retryAfterMs = SUBSCRIPTION_WINDOW_MS;
        this.handleGap();
        return;
      }
      if (frame.type === "error" && frame.code === "SNAPSHOT_UNAVAILABLE") {
        this.handleGap();
        return;
      }
      if (
        this.kind === "private" &&
        frame.type === "error" &&
        frame.code === "SESSION_INVALID"
      ) {
        this.handleAuthenticationFailure();
        return;
      }
      if (this.kind === "private" && frame.type === "error" && frame.code === "AUTH_FAILED") {
        // Ticket consumption also fails for expiry and handshake timeouts.
        this.handleGap();
        return;
      }
      if (!this.sequences.accept(frame)) return;
      if (this.kind === "public" && frame.type === "snapshot") this.attempt = 0;
      if (this.kind === "private" && (frame.type === "pong" || frame.type === "update")) {
        this.attempt = 0;
        this.setStatus("open");
      }
      for (const handler of this.frameHandlers.snapshot) {
        if (this.socket !== socket) break;
        handler(frame);
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      const generation = this.generation;
      this.socket = null;
      const wasGapClosed = this.gapClosedSocket;
      this.gapClosedSocket = false;
      this.sequences.reset();
      if (!this.stopped && !wasGapClosed) {
        this.emitGap();
      }
      // A gap handler may have closed the socket for good.
      if (generation !== this.generation) return;
      this.scheduleReconnect(retryAfterMs);
      this.setStatus("closed");
    };
    socket.onerror = () => {
      if (this.socket === socket) {
        try {
          socket.close();
        } catch {
          /* ignore */
        }
      }
    };
  }

  close(): void {
    this.stopped = true;
    this.generation += 1;
    this.gapClosedSocket = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      try {
        socket.close();
      } catch {
        /* ignore */
      }
    }
    this.setStatus("closed");
    this.sequences.reset();
  }

  private handleAuthenticationFailure(): void {
    this.close();
    (this.hooks.onAuthFailure ?? markSessionExpired)();
  }

  subscribe(channel: string): void {
    if (this.kind === "private") return;
    const count = this.channels.get(channel) ?? 0;
    this.channels.set(channel, count + 1);
    if (count > 0) return;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.send({ op: "subscribe", channel });
    } else {
      this.connect();
    }
  }

  unsubscribe(channel: string): void {
    if (this.kind === "private") return;
    const count = this.channels.get(channel) ?? 0;
    if (count === 0) return;
    if (count > 1) {
      this.channels.set(channel, count - 1);
      return;
    }
    this.channels.delete(channel);
    this.sequences.leave(channel);
    if (this.socket && this.socket.readyState === WebSocket.OPEN) this.send({ op: "unsubscribe", channel });
    if (this.kind === "public" && this.channels.size === 0) this.close();
  }

  /**
   * Asks again for a subscribed channel's snapshot; the server ignores a
   * repeated subscribe. Updates still in flight from before are dropped until
   * the new snapshot arrives instead of counting as a gap.
   */
  resubscribe(channel: string): void {
    if (this.kind === "private" || this.gapClosedSocket || !this.channels.has(channel)) return;
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.sequences.awaitSnapshot(channel);
    this.send({ op: "unsubscribe", channel });
    this.send({ op: "subscribe", channel });
  }

  private send(payload: Record<string, unknown>): void {
    try {
      this.socket?.send(JSON.stringify(payload));
    } catch {
      /* socket closed between checks */
    }
  }

  private setStatus(status: WsStatus): void {
    if (this.status === status) return;
    this.status = status;
    const generation = this.generation;
    for (const handler of this.statusHandlers.snapshot) {
      if (generation !== this.generation) break;
      handler(status);
    }
  }

  private scheduleReconnect(retryAfterMs = 0): void {
    if (this.stopped || this.timer) return;
    const backoff = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempt);
    const delay = Math.max(retryAfterMs, backoff) + Math.floor(Math.random() * 400);
    this.attempt += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.stopped) this.connect();
    }, delay);
  }

  private emitGap(): void {
    const generation = this.generation;
    for (const handler of this.gapHandlers.snapshot) {
      if (generation !== this.generation) break;
      handler(this.kind);
    }
  }

  private handleGap(): void {
    // A protocol gap closes the whole connection, so every subscribed stream
    // needs to reconcile the updates it can miss while reconnecting.
    const socket = this.socket;
    const generation = this.generation;
    this.gapClosedSocket = true;
    this.emitGap();
    if (generation !== this.generation || this.socket !== socket) return;
    this.sequences.reset();
    if (socket && socket.readyState < WebSocket.CLOSING) {
      socket.close();
    }
  }
}

function isAuthenticationError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.code === "SESSION_INVALID" || error.code === "AUTH_FAILED")
  );
}
