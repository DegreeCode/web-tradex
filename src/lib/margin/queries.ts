import { type QueryClient, infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { invalidateBatched } from "../query-batch";
import type { WsStatus } from "../ws";
import { apiData, buildQuery } from "../api";
import type { MarginPositionsData, MarginPosition } from "./contracts";
import { privateStaleTime } from "../hooks/socket";
import { LIVE_MARGIN_STATUSES } from "./rules";

const MARGIN_QUERY_KEYS = {
  positions: (accountId?: string) => ["margin-positions", accountId ?? "all"] as const,
  positionsAll: () => ["margin-positions"] as const,
  position: (positionId: string | null) => ["margin-position", positionId] as const,
  positionAll: () => ["margin-position"] as const,
};

const BALANCE_KEYS = [
  ["accounts"], ["portfolio"], ["nav"], ["orders"], ["my-trades"],
  ["realized-pnl"], ["pnl"], ["pnl-history"], ["order-groups"],
] as const;

export function invalidateMarginQueries(
  queryClient: QueryClient,
  // balances: false for events that only change risk (e.g. margin.warning).
  options?: { positionId?: string; balances?: boolean },
) {
  invalidateBatched(queryClient, [
    MARGIN_QUERY_KEYS.positionsAll(),
    options?.positionId
      ? MARGIN_QUERY_KEYS.position(options.positionId)
      : MARGIN_QUERY_KEYS.positionAll(),
    ...(options?.balances === false ? [] : BALANCE_KEYS),
  ]);
  if (options?.balances === false) return;
  invalidateBatched(queryClient, [["nav-history"]], { passive: true });
}

export function marginPositionsQueryOptions(
  options: { accountId?: string; limit?: number; enabled?: boolean; poll?: boolean },
  privateStatus: WsStatus,
) {
  const { accountId, limit = 50, enabled = true, poll = true } = options;
  return infiniteQueryOptions({
    queryKey: [...MARGIN_QUERY_KEYS.positions(accountId), limit],
    queryFn: ({ pageParam, signal }) =>
      apiData<MarginPositionsData>(
        `/api/v1/margin/positions${buildQuery({
          limit,
          cursor: pageParam,
          account_id: accountId || undefined,
        })}`,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.page?.has_more ? last.page.next_cursor : null),
    staleTime: privateStaleTime(privateStatus),
    // Equity and risk move without socket events; keep their price refresh.
    refetchInterval: (query) =>
      poll &&
      query.state.data?.pages.some((page) =>
        page.positions.some((position) => LIVE_MARGIN_STATUSES.has(position.status)),
      )
        ? 10_000
        : false,
    enabled,
  });
}

export function marginPositionQueryOptions(positionId: string | null, privateStatus: WsStatus) {
  return queryOptions({
    queryKey: MARGIN_QUERY_KEYS.position(positionId),
    queryFn: ({ signal }) => apiData<MarginPosition>(`/api/v1/margin/positions/${encodeURIComponent(positionId ?? "")}`, { signal }),
    enabled: Boolean(positionId),
    staleTime: privateStaleTime(privateStatus),
    refetchInterval: (query) =>
      query.state.data && LIVE_MARGIN_STATUSES.has(query.state.data.status) ? 5_000 : false,
  });
}
