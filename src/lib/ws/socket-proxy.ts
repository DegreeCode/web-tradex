import { SocketListeners } from "./listeners";
import type { WsFrame } from "../types";
import type { WsStatus, StreamSocket, WsKind, FrameHandler, GapHandler, StatusHandler } from "./contracts";

interface ProxyOwner {
  subscribe(channel: string): void;
  unsubscribe(channel: string): void;
  resubscribe(channel: string): void;
  retain(): void;
  release(): void;
}

/** What the hooks hold: this tab's reference counts and listeners for one kind. */
export class SocketProxy implements StreamSocket {
  readonly channels = new Map<string, number>();
  retains = 0;
  private status: WsStatus = "closed";
  private deliveryEpoch = 0;
  private deliverySuspended = false;
  private readonly frameHandlers = new SocketListeners<FrameHandler>();
  private readonly statusHandlers = new SocketListeners<StatusHandler>();
  private readonly gapHandlers = new SocketListeners<GapHandler>();

  constructor(
    private readonly kind: WsKind,
    private readonly owner: ProxyOwner,
  ) {}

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

  subscribe(channel: string): void {
    if (this.kind === "private") return;
    const count = this.channels.get(channel) ?? 0;
    this.channels.set(channel, count + 1);
    if (count === 0) this.owner.subscribe(channel);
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
    this.owner.unsubscribe(channel);
  }

  resubscribe(channel: string): void {
    if (this.kind === "public" && this.channels.has(channel)) this.owner.resubscribe(channel);
  }

  retain(): () => void {
    if (this.kind !== "private") return () => {};
    this.retains += 1;
    if (this.retains === 1) this.owner.retain();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.retains = Math.max(0, this.retains - 1);
      if (this.retains === 0) this.owner.release();
    };
  }

  emitFrame(frame: WsFrame): void {
    if (this.deliverySuspended) return;
    const epoch = this.deliveryEpoch;
    for (const handler of this.frameHandlers.snapshot) {
      if (epoch !== this.deliveryEpoch) break;
      handler(frame);
    }
  }

  emitGap(stream: string): void {
    if (this.deliverySuspended) return;
    const epoch = this.deliveryEpoch;
    for (const handler of this.gapHandlers.snapshot) {
      if (epoch !== this.deliveryEpoch) break;
      handler(stream);
    }
  }

  suspendDelivery(): void {
    this.deliveryEpoch += 1;
    this.deliverySuspended = true;
  }

  resumeDelivery(): void {
    this.deliverySuspended = false;
  }

  setStatus(status: WsStatus): void {
    if (this.status === status) return;
    this.status = status;
    const epoch = this.deliveryEpoch;
    for (const handler of this.statusHandlers.snapshot) {
      if (epoch !== this.deliveryEpoch) break;
      handler(status);
    }
  }
}
