import type { WsFrame } from "../types";
import type { WsKind } from "./contracts";
import { isPositiveSafeInteger, type WireFrame } from "./frames";

interface PendingSnapshot {
  seq: number;
  parts: number;
  nextPart: number;
  data: unknown[];
}

export class SocketSequences {
  private readonly publicSeq = new Map<string, number>();
  private readonly resubscribing = new Set<string>();
  private readonly partialSnapshots = new Map<string, PendingSnapshot>();
  private privateSeq: number | undefined;

  constructor(private readonly kind: WsKind, private readonly handleGap: () => void) {}

  forget(channel: string): void {
    this.publicSeq.delete(channel);
    this.partialSnapshots.delete(channel);
    this.resubscribing.delete(channel);
  }

  awaitSnapshot(channel: string): void {
    this.forget(channel);
    this.resubscribing.add(channel);
  }

  accept(frame: WsFrame): boolean {
    if (frame.type !== "snapshot" && frame.type !== "update") return true;
    if (!frame.stream || !isPositiveSafeInteger(frame.seq) || frame.version !== frame.seq) {
      this.handleGap();
      return false;
    }

    const seq = frame.seq;
    if (this.kind === "private") {
      // Private has no snapshot. The first live update starts the
      // connection-global sequence baseline at 1.
      if (frame.type === "snapshot") {
        this.handleGap();
        return false;
      }
      if (this.privateSeq === undefined) {
        if (seq !== 1) {
          this.handleGap();
          return false;
        }
        this.privateSeq = seq;
        return true;
      }
      if (seq !== this.privateSeq + 1) {
        this.handleGap();
        return false;
      }
      this.privateSeq = seq;
      return true;
    }

    if (frame.type === "snapshot") {
      this.resubscribing.delete(frame.stream);
      this.publicSeq.set(frame.stream, seq);
      return true;
    }
    if (this.resubscribing.has(frame.stream)) return false;
    const previous = this.publicSeq.get(frame.stream);
    if (previous === undefined || seq !== previous + 1) {
      this.handleGap();
      return false;
    }
    this.publicSeq.set(frame.stream, seq);
    return true;
  }

  /** The server splits large array snapshots; publish only their complete contents. */
  assembleSnapshot(frame: WireFrame): WireFrame | null {
    const stream = frame.stream;
    if (frame.part === undefined && frame.parts === undefined) {
      if (stream && this.partialSnapshots.has(stream)) {
        this.handleGap();
        return null;
      }
      return frame;
    }
    const { part, parts, seq } = frame;
    if (this.kind !== "public" || frame.type !== "snapshot" || !stream ||
        !isPositiveSafeInteger(seq) || frame.version !== seq ||
        !isPositiveSafeInteger(part) || !isPositiveSafeInteger(parts) || part > parts || !Array.isArray(frame.data)) {
      this.handleGap();
      return null;
    }
    let pending = this.partialSnapshots.get(stream);
    if (!pending && part === 1) {
      // Reuse the first part and append later rows without retaining raw frames
      // or repeatedly copying the already accumulated snapshot.
      pending = { seq, parts, nextPart: 1, data: frame.data };
      this.partialSnapshots.set(stream, pending);
    }
    if (!pending || pending.seq !== seq || pending.parts !== parts || pending.nextPart !== part) {
      this.handleGap();
      return null;
    }
    if (part !== 1) for (const row of frame.data) pending.data.push(row);
    pending.nextPart += 1;
    if (part !== parts) return null;
    this.partialSnapshots.delete(stream);
    const complete = { ...frame, data: pending.data };
    delete complete.part;
    delete complete.parts;
    return complete;
  }

  reset(): void {
    this.publicSeq.clear();
    this.resubscribing.clear();
    this.privateSeq = undefined;
    this.partialSnapshots.clear();
  }
}
