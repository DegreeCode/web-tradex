"use client";

import { useRef } from "react";
import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useQueryClient,
  type QueryClient,
  type InfiniteData,
  replaceEqualDeep,
} from "@tanstack/react-query";
import { apiPage, buildQuery } from "../api";
import { createCursorReplay } from "../cursor-replay";
import { currentDisclosures, mergeDisclosurePage } from "../disclosure-cache";
import { useSignedIn } from "../session-mode";
import type { Disclosure, Page } from "../types";
import { useChannelFrames } from "./socket";

const cursorReplay = createCursorReplay<Page<Disclosure>>();
const pendingReads = new WeakMap<QueryClient, Set<(rows: Disclosure[]) => void>>();

function mergeDisclosureHead(
  queryClient: QueryClient, current: InfiniteData<Page<Disclosure>>, rows: Disclosure[], symbol?: string, type?: string,
): InfiniteData<Page<Disclosure>> {
  const olderIds = new Set(current.pages.slice(1).flatMap(page => page.data.map(row => row.disclosure_id)));
  const page = mergeDisclosurePage(queryClient, current.pages[0], rows.filter(row => !olderIds.has(row.disclosure_id)), symbol, type);
  return page === current.pages[0] ? current : { ...current, pages: [page, ...current.pages.slice(1)] };
}

export async function loadDisclosurePage(
  queryClient: QueryClient,
  options: { symbol?: string; type?: string; limit: number; cursor?: string | null; signal?: AbortSignal },
): Promise<Page<Disclosure>> {
  const { symbol, type, limit, cursor, signal } = options;
  const path = symbol
    ? `/api/v1/market/symbols/${encodeURIComponent(symbol)}/disclosures`
    : "/api/v1/market/disclosures";
  // The public feed keeps only 50 rows. Retain matching arrivals for this
  // request even if other symbols push them out before the response arrives.
  const before = new Set(queryClient.getQueryData<Disclosure[]>(["public-disclosures"])?.map(row => row.disclosure_id));
  const received = new Map<string, Disclosure>();
  const record = (rows: Disclosure[]) => {
    for (const row of rows) {
      if (symbol && row.symbol !== symbol || type && row.type !== type || before.has(row.disclosure_id)) continue;
      received.set(row.disclosure_id, row);
    }
  };
  let reads = pendingReads.get(queryClient);
  if (!reads) {
    reads = new Set();
    pendingReads.set(queryClient, reads);
  }
  reads.add(record);
  let response: Page<Disclosure>;
  try {
    response = await apiPage<Disclosure>(`${path}${buildQuery({ type, limit, cursor })}`, { signal });
  } finally {
    reads.delete(record);
    if (!reads.size) pendingReads.delete(queryClient);
  }
  const page = { ...response, data: currentDisclosures(queryClient, response.data, symbol)
    .map(row => symbol && !row.symbol ? { ...row, symbol } : row) };
  const arrivals = currentDisclosures(queryClient, [...received.values()], symbol);
  if (cursor) {
    if (arrivals.length) cursorReplay.record(page, data => mergeDisclosureHead(queryClient, data, arrivals, symbol, type));
    return page;
  }
  // An empty REST page is authoritative. Only events received during this
  // request can extend it; an old socket snapshot must not fill it back in.
  if (!page.data.length) return mergeDisclosurePage(queryClient, page, arrivals, symbol, type);
  const live = queryClient.getQueryData<Disclosure[]>(["public-disclosures"]) ?? [];
  const cached = currentDisclosures(queryClient, live.filter(row => !received.has(row.disclosure_id)), symbol);
  return mergeDisclosurePage(queryClient, page, [...cached, ...arrivals], symbol, type);
}

type DisclosureOptions = { symbol?: string; type?: string; limit?: number; enabled?: boolean };

export function disclosureListOptions(options: DisclosureOptions) {
  const { symbol, type, limit = 30, enabled = true } = options;
  return infiniteQueryOptions({
    queryKey: ["disclosures", symbol ?? "all", type ?? "all", limit],
    queryFn: ({ client, pageParam, signal }) => loadDisclosurePage(client, { symbol, type, limit, cursor: pageParam, signal }),
    initialPageParam: null as string | null,
    structuralSharing: cursorReplay.structuralSharing,
    getNextPageParam: (last) => (last.page.has_more ? last.page.next_cursor : null),
    enabled,
    staleTime: Infinity,
    refetchInterval: false,
    // Relisting invalidates inactive lists, which reload on their next visit.
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useDisclosures(options: DisclosureOptions = {}) {
  const signedIn = useSignedIn();
  return useInfiniteQuery(disclosureListOptions({ ...options, enabled: signedIn && options.enabled !== false }));
}

export function reconcileDisclosures(queryClient: QueryClient, incoming: Disclosure[], snapshot = false) {
  // Global market-state frames have no disclosure identity and are handled separately.
  const rows = currentDisclosures(queryClient, incoming.filter((row) => row.disclosure_id && row.occurred_at));
  pendingReads.get(queryClient)?.forEach(record => record(rows));
  const old = queryClient.getQueryData<Disclosure[]>(["public-disclosures"]);
  const live = mergeDisclosurePage(queryClient, { data: [], page: { has_more: false, next_cursor: null } },
    [...(snapshot ? [] : currentDisclosures(queryClient, old ?? [])), ...rows]).data.slice(0, 50);
  const next = replaceEqualDeep(old, live);
  if (next !== old) queryClient.setQueryData(["public-disclosures"], next);
  const symbols = new Set(rows.map(row => row.symbol));
  const types = new Set(rows.map(row => row.type));
  for (const [key, current] of queryClient.getQueriesData<InfiniteData<Page<Disclosure>>>({
    queryKey: ["disclosures"],
    predicate: ({ queryKey }) => (queryKey[1] === "all" || symbols.has(queryKey[1] as string)) &&
      (queryKey[2] === "all" || types.has(queryKey[2] as string)),
  })) {
    if (!current?.pages.length) continue;
    const invalidated = queryClient.getQueryState(key)?.isInvalidated;
    const symbol = key[1] === "all" ? undefined : key[1] as string;
    const type = key[2] === "all" ? undefined : key[2] as string;
    const merged = mergeDisclosureHead(queryClient, current, rows, symbol, type);
    if (merged === current) continue;
    queryClient.setQueryData(key, merged);
    // A partial live update cannot satisfy a requested full REST refresh.
    if (invalidated) void queryClient.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
  }
}

export function invalidateDisclosureQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: ["disclosures"], refetchType: "active" });
}

export function useDisclosureStream(enabled = true) {
  const queryClient = useQueryClient();
  const recoveryRequested = useRef(false);
  useChannelFrames("public", enabled ? "disclosures" : null, (frame) => {
    recoveryRequested.current = false;
    if (frame.type === "snapshot" && Array.isArray(frame.data)) {
      reconcileDisclosures(queryClient, frame.data as Disclosure[], true);
    } else if (frame.type === "update" && frame.data) {
      reconcileDisclosures(queryClient, [frame.data as Disclosure]);
    }
  }, () => {
    if (recoveryRequested.current) return;
    recoveryRequested.current = true;
    void invalidateDisclosureQueries(queryClient);
  });
}
