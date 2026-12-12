/**
 * Applies notification changes (private frames and read mutations) to every
 * cached notification list without refetching what is already complete.
 */
import { replaceEqualDeep, type QueryClient, type QueryKey } from "@tanstack/react-query";

import { apiPage } from "./api";
import type { Notification, Page, WsFrame } from "./types";

type NotificationChange = (
  page: Page<Notification>, allowInsert: boolean, laterPageIds: ReadonlySet<string>, limit: number,
) => Page<Notification>;
type NotificationPage = Page<Notification> & { liveOverflow?: true };
const pendingReads = new WeakMap<QueryClient, Set<(change: NotificationChange) => void>>();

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
    let page = await apiPage<Notification>(path, { signal: options.signal });
    const cached = options.queryKey
      ? queryClient.getQueryData<{ pages?: Page<Notification>[] }>(options.queryKey)
      : undefined;
    const laterPageIds = new Set(cached?.pages?.slice(1).flatMap((page) =>
      page.data.map((row) => row.notification_id)));
    const limit = Number(new URL(path, "http://localhost").searchParams.get("limit")) || 50;
    for (const change of changes) page = change(page, !options.cursor, laterPageIds, limit);
    return options.unreadOnly ? { ...page, data: page.data.filter((row) => !row.read) } : page;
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
  if (existing && existing.version > incoming.version) return rows;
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
    if (index >= 0) existing ??= page.data[index];
    return index;
  });
  const stale = Boolean(existing && incoming.version < existing.version);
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

export function updateNotificationCaches(
  queryClient: QueryClient,
  incoming: Notification,
): void {
  publishNotificationChange(queryClient, (page, allowInsert, laterPageIds, limit) =>
    updateNotificationCache(page, incoming, false, allowInsert && !laterPageIds.has(incoming.notification_id), limit) as Page<Notification>);
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ["notifications"] })) {
    const { queryKey, state: { data: current } } = query;
    const location = locateNotification(current, incoming);
    if (location.refetch) {
      void queryClient.invalidateQueries({ queryKey, exact: true });
      continue;
    }
    const unreadOnly = queryKey[1] === "unread" || queryKey[2] === "unread";
    const limit = typeof queryKey[3] === "number" ? queryKey[3] : 50;
    const next = patchNotification(current, incoming, unreadOnly, true, limit, location);
    if (next !== current || query.state.isInvalidated || query.state.status === "error") {
      queryClient.setQueryData(queryKey, next);
    }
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
  ids: ReadonlySet<string> | "all",
): void {
  const matches = (row: Notification) => ids === "all" || ids.has(row.notification_id);
  publishNotificationChange(queryClient, (page) => ({
    ...page,
    data: page.data.map((row) => matches(row) && !row.read ? { ...row, read: true } : row),
  }));
  for (const [queryKey, current] of queryClient.getQueriesData({ queryKey: ["notifications"] })) {
    if (!Array.isArray(queryKey)) continue;
    const unreadOnly = queryKey[1] === "unread" || queryKey[2] === "unread";
    queryClient.setQueryData(queryKey, mapNotificationRows(
      current,
      (rows) => unreadOnly
        ? rows.filter((row) => !matches(row))
        : rows.map((row) => (matches(row) && !row.read ? { ...row, read: true } : row)),
      unreadOnly && ids === "all",
    ));
  }
  // Unread rows beyond a truncated page may now move into it.
  const unread = queryClient.getQueryData<Page<Notification>>(["notifications", "unread"]);
  if (ids !== "all" && unread?.page.has_more) {
    void queryClient.invalidateQueries({ queryKey: ["notifications", "unread"] });
  }
}

/** Snapshot the rows known before a potentially slow read-all request begins. */
export function notificationIdsInCaches(queryClient: QueryClient): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const [, current] of queryClient.getQueriesData({ queryKey: ["notifications"] })) {
    for (const page of notificationPages(current)) {
      for (const row of page.data) ids.add(row.notification_id);
    }
  }
  return ids;
}
