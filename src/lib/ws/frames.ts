import type { WsFrame } from "../types";

export interface WireFrame extends WsFrame {
  part?: number;
  parts?: number;
}

export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isWsFrame(value: unknown): value is WireFrame {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const frame = value as Record<string, unknown>;
  return (
    (frame.type === "snapshot" || frame.type === "update" || frame.type === "pong" || frame.type === "error") &&
    (frame.stream === undefined || (typeof frame.stream === "string" && frame.stream.length > 0)) &&
    (frame.code === undefined || typeof frame.code === "string") &&
    (frame.event === undefined || typeof frame.event === "string")
  );
}

// Only 16+ digits can lose integer precision. Inspect those literals before
// JSON.parse rounds them, including large fractions rounded to a safe integer.
export function hasUnsafeProtocolInteger(raw: string): boolean {
  const matches = raw.matchAll(/"(?:seq|version|sequence)"\s*:\s*(-?\d{16,})([.eE]?)/g);
  for (const match of matches) {
    if (match[2] || !Number.isSafeInteger(Number(match[1]))) return true;
  }
  return false;
}
