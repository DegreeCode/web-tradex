"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type UseQueryResult,
} from "@tanstack/react-query";
import { apiData, apiPage, buildQuery, patchIdempotentData, postIdempotentData } from "../api";
import { invalidateBatched } from "../query-batch";
import type { Page, Transfer, TransferRequest } from "../types";
import { useSocketStatus, privateStaleTime } from "./socket";

type TransferHistory = InfiniteData<Page<Transfer>, string | null>;

function mergeTransferHead(old: TransferHistory, fresh: Page<Transfer>): TransferHistory {
  const first = { pages: [fresh], pageParams: [null] };
  if (old.pages.length === 1 || !fresh.page.has_more) return first;

  const seen = new Set(fresh.data.map(row => row.transfer_id));
  let overlap = false;
  const pages = old.pages.map((page, index) => {
    if (!page.data.some(row => seen.has(row.transfer_id))) {
      return index ? page : { ...page, data: [...fresh.data, ...page.data] };
    }
    overlap = true;
    const remaining = page.data.filter(row => !seen.has(row.transfer_id));
    return { ...page, data: index ? remaining : [...fresh.data, ...remaining] };
  });
  // A full page of new transfers can hide a gap. Keep the server's fresh
  // cursor so "load more" cannot skip straight past the missing rows.
  return overlap ? { ...old, pages } : first;
}

export function useTransfers(scope: "mine" | "approval" = "mine", limit = 50) {
  const privateStatus = useSocketStatus("private");
  const queryClient = useQueryClient();
  const queryKey = ["transfers", scope, limit] as const;
  const headKey = ["transfer-head", scope, limit] as const;
  const history = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      apiPage<Transfer>(`/api/v1/transfers${buildQuery({ scope, limit, cursor: pageParam })}`, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.page.has_more ? last.page.next_cursor : null),
    staleTime: privateStaleTime(privateStatus),
  });
  // Poll the head independently: v5 infinite-query refetches visit every loaded
  // page. Explicit refreshes and mutation invalidations still reconcile history.
  const head = useQuery({
    queryKey: headKey,
    queryFn: async ({ signal }) => {
      const before = queryClient.getQueryState<TransferHistory>(queryKey);
      const fresh = await apiPage<Transfer>(`/api/v1/transfers${buildQuery({ scope, limit })}`, { signal });
      const current = queryClient.getQueryState<TransferHistory>(queryKey);
      // Structural sharing can retain the first page through a full refresh.
      // A stale poll must not overwrite it or clear an invalidation.
      if (!signal.aborted && current?.data?.pages.length && current.fetchStatus === "idle" &&
          !current.isInvalidated && current.dataUpdateCount === before?.dataUpdateCount &&
          current.data === before.data) {
        queryClient.setQueryData(queryKey, mergeTransferHead(current.data, fresh));
      }
      return fresh;
    },
    initialData: () => history.data?.pages[0],
    initialDataUpdatedAt: history.dataUpdatedAt,
    enabled: Boolean(history.data) && privateStatus !== "open",
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: privateStatus === "open" ? false : 30_000,
    staleTime: 30_000,
  });
  const headError = head.isError && head.errorUpdatedAt >= history.dataUpdatedAt ? head.error : null;
  return {
    ...history,
    isError: history.isError || Boolean(headError),
    error: history.error ?? headError,
    refetch: async (...args: Parameters<typeof history.refetch>) => {
      await queryClient.cancelQueries({ queryKey: headKey, exact: true });
      const result = await history.refetch(...args);
      if (result.isSuccess) queryClient.setQueryData(headKey, result.data.pages[0]);
      return result;
    },
  };
}

export function useTransferDetails(transfers: Transfer[]): UseQueryResult<Transfer>[] {
  return useQueries({
    queries: transfers.map((transfer) => ({
      queryKey: ["transfer", transfer.transfer_id],
      queryFn: ({ signal }) => apiData<Transfer>(`/api/v1/transfers/${encodeURIComponent(transfer.transfer_id)}`, { signal }),
      // Settled transfers no longer change; only pending ones need refreshing.
      staleTime: transfer.status === "PENDING" ? 15_000 : Infinity,
    })),
  });
}

export function useCreateTransfer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TransferRequest) =>
      postIdempotentData<Transfer>("/api/v1/transfers", payload),
    onSuccess: () => {
      invalidateBatched(queryClient, [["transfers"], ["accounts"], ["portfolio"], ["nav"]]);
    },
  });
}

type TransferAction = "acceptance" | "rejection" | "cancellation";

export function useTransferAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ transferId, action }: { transferId: string; action: TransferAction }) => {
      if (action === "cancellation") {
        return postIdempotentData<Transfer>(
          `/api/v1/transfers/${encodeURIComponent(transferId)}/cancellation`,
          {},
        );
      }
      return patchIdempotentData<Transfer>(
        `/api/v1/transfers/${encodeURIComponent(transferId)}/recipient-decision`,
        { decision: action === "acceptance" ? "ACCEPT" : "REJECT" },
      );
    },
    onSuccess: () => {
      invalidateBatched(queryClient, [["transfers"], ["transfer"], ["accounts"], ["portfolio"], ["nav"]]);
    },
  });
}
