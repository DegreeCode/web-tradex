import { replaceEqualDeep, type InfiniteData } from "@tanstack/react-query";

/**
 * TanStack captures earlier pages before requesting a cursor. Its combined
 * result can overwrite live changes made during load-more or a multi-page
 * refetch. Associate each response with those edits until the result commits.
 * Cancelled responses can be collected without retaining the query or client.
 */
export function createCursorReplay<T extends object>() {
  type Replay = (data: InfiniteData<T>, cursorIndex: number) => InfiniteData<T>;
  const pending = new WeakMap<T, Replay>();
  return {
    record(page: T, replay: Replay) {
      pending.set(page, replay);
    },
    structuralSharing(previous: unknown, value: unknown) {
      let next = value as InfiniteData<T>;
      for (let i = 1; i < next.pages.length; i++) {
        const page = next.pages[i];
        const replay = pending.get(page);
        if (!replay) continue;
        pending.delete(page);
        next = replay(next, i);
      }
      return replaceEqualDeep(previous, next);
    },
  };
}
