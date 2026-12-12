/**
 * Applies notification changes (private frames and read mutations) to every
 * cached notification list without refetching what is already complete.
 */
import { replaceEqualDeep, type Query, type QueryClient, type QueryKey } from "@tanstack/react-query";

import { apiPage } from "./api";
import { createCursorReplay } from "./cursor-replay";
import type { Notification, Page, WsFrame } from "./types";

type NotificationChange = (
  page: Page<Notification>,
  options: { unreadOnly: boolean; allowInsert: boolean; laterPageIds: ReadonlySet<string>; limit: number },
) => Page<Notification>;
type NotificationPage = Page<Notification> & { liveOverflow?: true };
const pendingReads = new WeakMap<QueryClient, Set<(change: NotificationChange) => void>>();
type Replay = (page: NotificationPage, allowInsert: boolean, laterPageIds: ReadonlySet<string>) => NotificationPage;
const cursorReplay = createCursorReplay<NotificationPage>();
export const shareNotificationPages = cursorReplay.structuralSharing;

// An unread-only cache drops the row when it is read. Retain only recent
// IDs and their read versions so delayed frames cannot add them back.
const MAX_RECENT_READS = 256;
const recentReads = new WeakMap<QueryClient, Map<string, number>>();

function readVersions(client: QueryClient): Map<string, number> {
  let versions = recentReads.get(client);
  if (!versions) {
    versions = new Map();
    recentReads.set(client, versions);
  }
  return versions;
}

function rememberRead(versions: Map<string, number>, id: string, version: number): void {
  if ((versions.get(id) ?? 0) >= version) return;
  versions.delete(id);
  versions.set(id, version);
  if (versions.size > MAX_RECENT_READS) versions.delete(versions.keys().next().value!);
}

export function clearNotificationReads(client: QueryClient): void {
  recentReads.delete(client);
}

function laterIds(pages?: NotificationPage[]): Set<string> {
  const ids = new Set<string>();
  for (let i = 1; pages && i < pages.length; i++) {
    for (const row of pages[i].data) ids.add(row.notification_id);
  }
  return ids;
}

/** Preserve events and read actions received while an older REST page is loading. */
export async function loadNotificationPage(
  queryClient: QueryClient,
  path: string,
  options: { unreadOnly: boolean; cursor?: string | null; signal?: AbortSignal; queryKey?: QueryKey },
): Promise<Page<Notification>> {
  let listeners = pendingReads.get(queryClient);
  if (!listeners) {
    listeners = new Set();
    pendingReads.set(queryClient, listeners);
  }
  const changes: NotificationChange[] = [];
  const recordChange = (change: NotificationChange) => { changes.push(change); };
  listeners.add(recordChange);
  try {
    const response = await apiPage<Notification>(path, { signal: options.signal });
    const { unreadOnly, cursor, queryKey } = options;
    const page = unreadOnly ? { ...response, data: response.data.filter(row => !row.read) } : response;
    if (!changes.length) return page;
    const cached = !cursor && queryKey
      ? queryClient.getQueryData<{ pages?: Page<Notification>[] }>(queryKey)
      : undefined;
    const limit = Number(new URL(path, "http://localhost").searchParams.get("limit")) || 50;
    const replay: Replay = (current, allowInsert, laterPageIds) => {
      const scope = { unreadOnly, allowInsert, laterPageIds, limit };
      for (const change of changes) current = change(current, scope);
      return current;
    };
    const result = replay(page, !cursor, laterIds(cached?.pages));
    if (cursor) cursorReplay.record(result, (data, cursorIndex) => {
      const pages = data.pages.slice();
      const later = laterIds(pages);
      for (let i = 0; i < cursorIndex; i++) pages[i] = replay(pages[i], i === 0, later);
      if (pages[0].liveOverflow) return { pages: [pages[0]], pageParams: data.pageParams.slice(0, 1) };
      return { ...data, pages };
    });
    return result;
  } finally {
    listeners.delete(recordChange);
    if (listeners.size === 0) pendingReads.delete(queryClient);
  }
}

function publishNotificationChange(queryClient: QueryClient, change: NotificationChange): void {
  for (const listener of pendingReads.get(queryClient) ?? []) listener(change);
}

export function isNotification(value: unknown): value is Notification {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.notification_id === "string" &&
    typeof row.kind === "string" &&
    typeof row.title === "string" &&
    typeof row.body === "string" &&
    typeof row.version === "number" &&
    Number.isSafeInteger(row.version) &&
    typeof row.pinned === "boolean" &&
    typeof row.read === "boolean" &&
    typeof row.created_at === "string" &&
    typeof row.updated_at === "string" &&
    (row.expires_at === null || typeof row.expires_at === "string")
  );
}

export function notificationFromPrivateFrame(frame: WsFrame): Notification | null {
  if (!frame.data || typeof frame.data !== "object") return null;
  const outer = frame.data as Record<string, unknown>;
  return isNotification(outer.data) ? outer.data : null;
}

function createdTime(row: Notification): number {
  const time = Date.parse(row.created_at);
  return Number.isFinite(time) ? time : 0;
}

// Reads are monotonic within a version. A later edit (or another fill in
// the same trade batch) advances the version and can become unread again.
function supersedes(existing: Notification | undefined, incoming: Notification): boolean {
  return !!existing && (existing.version > incoming.version ||
    existing.version === incoming.version && existing.read && !incoming.read);
}

// Lists use sort=pinned: the most recently pinned rows first, then unpinned
// rows newest first. The pin time isn't exposed, so a row that becomes pinned
// is treated as the latest pin.
function insertNotification(rows: Notification[], incoming: Notification): Notification[] {
  const incomingTime = createdTime(incoming);
  const index = incoming.pinned
    ? 0
    : rows.findIndex((row) => !row.pinned && createdTime(row) < incomingTime);
  return index < 0 ? [...rows, incoming] : [...rows.slice(0, index), incoming, ...rows.slice(index)];
}

function patchPageRows(
  page: NotificationPage, index: number, incoming: Notification, unreadOnly: boolean,
): Notification[] {
  const rows = page.data;
  const existing = rows[index];
  if (supersedes(existing, incoming)) return rows;
  if (unreadOnly && incoming.read) {
    if (!existing) return rows;
    const next = rows.slice();
    next.splice(index, 1);
    return next;
  }
  if (existing && existing.pinned === incoming.pinned) {
    const row = replaceEqualDeep(existing, incoming);
    if (row === existing) return rows;
    const next = rows.slice();
    next[index] = row;
    return next;
  }
  const oldest = rows.at(-1);
  if (!existing && page.page.has_more && oldest && !incoming.pinned &&
      createdTime(incoming) < createdTime(oldest)) return rows;
  if (!existing) return insertNotification(rows, incoming);
  const otherRows = rows.slice();
  otherRows.splice(index, 1);
  return insertNotification(otherRows, incoming);
}

function notificationPages(value: unknown): Page<Notification>[] {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  const pages = Array.isArray(record.pages) ? record.pages : [value];
  return pages.filter((page): page is Page<Notification> =>
    Boolean(page) && typeof page === "object" && Array.isArray((page as { data?: unknown }).data));
}

export function notificationCacheNeedsRefresh(value: unknown): boolean {
  return notificationPages(value).some((page) => (page as NotificationPage).liveOverflow);
}

/** Trimming changes the cursor boundary; recover it before loading older rows. */
export async function fetchNextNotificationPage<T extends { data?: unknown }>(query: {
  data?: unknown;
  refetch: (options: { throwOnError: true }) => Promise<T>;
  fetchNextPage: () => Promise<T>;
}): Promise<T> {
  if (notificationCacheNeedsRefresh(query.data)) {
    const refreshed = await query.refetch({ throwOnError: true });
    // More arrivals can overflow the REST page while it is loading. Leave the
    // control available for another refresh instead of following a stale cursor.
    if (notificationCacheNeedsRefresh(refreshed.data)) return refreshed;
  }
  return query.fetchNextPage();
}

// Locate every loaded copy once. Overlapping REST pages can contain the same ID.
function locateNotification(value: unknown, incoming: Notification) {
  const record = value as { pages?: NotificationPage[]; pageParams?: unknown[] } | null;
  const list = record?.pages;
  const infinite = Array.isArray(list);
  const pages = infinite ? list : [value as NotificationPage];
  let existing: Notification | undefined;
  const indices = pages.map(page => {
    if (!Array.isArray(page?.data) || !page.page) return -1;
    const index = page.data.findIndex(row => row.notification_id === incoming.notification_id);
    if (index >= 0 && !supersedes(existing, page.data[index])) existing = page.data[index];
    return index;
  });
  const stale = supersedes(existing, incoming);
  const refetch = Boolean(existing && !stale && existing.pinned !== incoming.pinned &&
    (pages.length > 1 || pages[0]?.page?.has_more));
  return { record, pages, infinite, indices, existing, stale, refetch };
}

/** A partial list cannot place a changed pin in the server's pin order. */
export function pinChangeNeedsRefetch(value: unknown, incoming: Notification): boolean {
  return locateNotification(value, incoming).refetch;
}

function patchNotification(
  value: unknown, incoming: Notification, unreadOnly: boolean, allowInsert: boolean, limit: number,
  location: ReturnType<typeof locateNotification>,
): unknown {
  const { record, infinite, pages, indices, existing, stale } = location;
  if (stale && infinite) return value;
  let nextPages: NotificationPage[] | undefined;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!Array.isArray(page?.data) || !page.page) continue;
    const apply = indices[i] >= 0 || (!existing && allowInsert && i === 0);
    const data = apply ? patchPageRows(page, indices[i], incoming, unreadOnly) : page.data;
    const overflow = data.length > limit;
    if (!overflow && data === page.data) continue;
    const next = overflow
      ? { ...page, data: data.slice(0, limit), liveOverflow: true as const, page: { ...page.page, has_more: true } }
      : { ...page, data };
    if (!infinite) return next;
    (nextPages ??= pages.slice())[i] = next;
  }
  // Once the head is trimmed its old cursor would skip displaced rows.
  const head = (nextPages ?? pages)[0];
  if (pages.length > 1 && head?.liveOverflow) {
    return { ...record, pages: [head],
      ...(Array.isArray(record?.pageParams) ? { pageParams: record.pageParams.slice(0, 1) } : {}) };
  }
  return nextPages ? { ...record, pages: nextPages } : value;
}

export function updateNotificationCache(
  value: unknown, incoming: Notification, unreadOnly: boolean, allowInsert = true, limit = 50,
): unknown {
  return patchNotification(value, incoming, unreadOnly, allowInsert, limit, locateNotification(value, incoming));
}

function writeNotificationCache(queryClient: QueryClient, query: Query, next: unknown): void {
  if (next === query.state.data) return;
  // A partial patch cannot close a stream gap. setQueryData clears the
  // invalidation that schedules the next authoritative REST refresh.
  const invalidated = query.state.isInvalidated;
  queryClient.setQueryData(query.queryKey, next);
  if (invalidated) query.invalidate();
}

export function updateNotificationCaches(
  queryClient: QueryClient,
  incoming: Notification,
): void {
  const versions = readVersions(queryClient);
  const alreadyRead = () => !incoming.read && (versions.get(incoming.notification_id) ?? 0) >= incoming.version;
  if (alreadyRead()) return;
  if (incoming.read) rememberRead(versions, incoming.notification_id, incoming.version);
  const targets = queryClient.getQueryCache().findAll({ queryKey: ["notifications"] })
    .map(query => ({ query, location: locateNotification(query.state.data, incoming) }));
  // An unread list no longer contains a row that was marked read. Check the
  // other lists first so an old frame cannot insert it back into the badge.
  if (targets.some(({ location }) => location.stale)) return;
  publishNotificationChange(queryClient, (page, { unreadOnly, allowInsert, laterPageIds, limit }) => {
    // The first REST page can reveal the version of a pending batch read.
    const row = alreadyRead() ? { ...incoming, read: true } : incoming;
    return updateNotificationCache(page, row, unreadOnly, allowInsert && !laterPageIds.has(row.notification_id), limit) as Page<Notification>;
  });
  for (const { query, location } of targets) {
    const { queryKey, state: { data: current } } = query;
    if (location.refetch) {
      void queryClient.invalidateQueries({ queryKey, exact: true });
      continue;
    }
    const unreadOnly = queryKey[1] === "unread" || queryKey[2] === "unread";
    const limit = typeof queryKey[3] === "number" ? queryKey[3] : 50;
    const next = patchNotification(current, incoming, unreadOnly, true, limit, location);
    writeNotificationCache(queryClient, query, next);
  }
  // A truncated unread page cannot tell how many unseen rows remain after a read.
  const unread = queryClient.getQueryData<Page<Notification>>(["notifications", "unread"]);
  if (incoming.read && unread?.page.has_more) {
    void queryClient.invalidateQueries({ queryKey: ["notifications", "unread"] });
  }
}

function mapNotificationRows(
  value: unknown,
  map: (rows: Notification[]) => Notification[],
  exhausted: boolean,
): unknown {
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const mapPage = (page: unknown) => {
    if (!page || typeof page !== "object" || !Array.isArray((page as { data?: unknown }).data)) return page;
    const pageRecord = page as Page<Notification>;
    const next: NotificationPage = {
      ...pageRecord,
      data: map(pageRecord.data),
      page: exhausted ? { has_more: false, next_cursor: null } : pageRecord.page,
    };
    if (exhausted) delete next.liveOverflow;
    return next;
  };
  if (Array.isArray(record.pages)) return { ...record, pages: record.pages.map(mapPage) };
  return mapPage(value);
}

/**
 * Applies a successful read to cached lists instead of refetching them. `all`
 * means every notification was read, so unread lists become complete and empty.
 */
export function markNotificationsReadInCaches(
  queryClient: QueryClient,
  ids: ReadonlySet<string> | ReadonlyMap<string, number> | "all",
): void {
  const versions = readVersions(queryClient);
  if (ids !== "all") {
    // Versions start at one. An ID-only acknowledgement can precede the
    // first loaded row, whose actual version is recorded when replayed.
    for (const id of ids.keys()) rememberRead(versions, id, "get" in ids ? ids.get(id)! : 1);
  }
  const matches = (row: Notification) => {
    const selected = ids === "all" || ("get" in ids
      ? row.version <= (ids.get(row.notification_id) ?? -1)
      : ids.has(row.notification_id));
    if (selected) rememberRead(versions, row.notification_id, row.version);
    return selected;
  };
  const markRead = (rows: Notification[], unreadOnly: boolean) => unreadOnly
    ? rows.filter(row => !matches(row))
    : rows.map(row => matches(row) && !row.read ? { ...row, read: true } : row);
  publishNotificationChange(queryClient, (page, { unreadOnly }) => ({ ...page, data: markRead(page.data, unreadOnly) }));
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ["notifications"] })) {
    const { queryKey, state: { data: current } } = query;
    const unreadOnly = queryKey[1] === "unread" || queryKey[2] === "unread";
    writeNotificationCache(queryClient, query, mapNotificationRows(
      current,
      rows => markRead(rows, unreadOnly),
      unreadOnly && ids === "all",
    ));
  }
  // Unread rows beyond a truncated page may now move into it.
  const unread = queryClient.getQueryData<Page<Notification>>(["notifications", "unread"]);
  if (ids !== "all" && unread?.page.has_more) {
    void queryClient.invalidateQueries({ queryKey: ["notifications", "unread"] });
  }
}

/** Snapshot versions before a potentially slow batch or read-all request. */
export function notificationIdsInCaches(
  queryClient: QueryClient, selected?: ReadonlySet<string>,
): ReadonlyMap<string, number> {
  const ids = new Map<string, number>();
  for (const [, current] of queryClient.getQueriesData({ queryKey: ["notifications"] })) {
    for (const page of notificationPages(current)) {
      for (const row of page.data) {
        if (selected && !selected.has(row.notification_id)) continue;
        ids.set(row.notification_id, Math.max(ids.get(row.notification_id) ?? 0, row.version));
      }
    }
  }
  return ids;
}
