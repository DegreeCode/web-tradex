"use client";

import { useSocketStatus } from "../hooks/socket";
import { useInfiniteQuery, useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { marginPositionsQueryOptions, marginPositionQueryOptions, invalidateMarginQueries } from "./queries";
import { apiData, postIdempotentData } from "../api";
import type {
  MarginSimulation,
  MarginCreateRequest,
  MarginPosition,
  MarginAddCollateralRequest,
  MarginReductionRequest,
  MarginClosureRequest,
} from "./contracts";

export function useMarginPositions(
  options: { accountId?: string; limit?: number; enabled?: boolean; poll?: boolean } = {},
) {
  const privateStatus = useSocketStatus("private");
  return useInfiniteQuery(marginPositionsQueryOptions(options, privateStatus));
}

export function useMarginPosition(positionId: string | null) {
  const privateStatus = useSocketStatus("private");
  return useQuery(marginPositionQueryOptions(positionId, privateStatus));
}

/** Explicit preview; input changes discard it, while live prices stay outside the key. */
export function useMarginSimulation(path: string | null, payload: object | null, referencePrice?: string) {
  return useQuery({
    queryKey: ["margin-simulation", path, payload],
    queryFn: ({ signal }) =>
      apiData<MarginSimulation>(path ?? "", {
        method: "POST",
        body: payload && referencePrice ? { ...payload, slippage_reference_price: referencePrice } : payload,
        signal,
      }),
    enabled: false,
    gcTime: 0,
    retry: false,
  });
}

export function useCreateMarginPosition() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: MarginCreateRequest) =>
      postIdempotentData<MarginPosition>("/api/v1/margin/positions", payload),
    onSuccess: (data) => {
      invalidateMarginQueries(queryClient, { positionId: data.position_id });
    },
  });
}

export function useAddMarginCollateral(positionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: MarginAddCollateralRequest) =>
      postIdempotentData<MarginPosition>(
        `/api/v1/margin/positions/${encodeURIComponent(positionId)}/collateral`,
        payload,
      ),
    onSuccess: () => {
      invalidateMarginQueries(queryClient, { positionId });
    },
  });
}

export function useReduceMarginPosition(positionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: MarginReductionRequest) =>
      postIdempotentData<MarginPosition>(
        `/api/v1/margin/positions/${encodeURIComponent(positionId)}/reductions`,
        payload,
      ),
    onSuccess: () => {
      invalidateMarginQueries(queryClient, { positionId });
    },
  });
}

export function useCloseMarginPosition(positionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: MarginClosureRequest = {}) =>
      postIdempotentData<MarginPosition>(
        `/api/v1/margin/positions/${encodeURIComponent(positionId)}/closure`,
        payload,
      ),
    onSuccess: () => {
      invalidateMarginQueries(queryClient, { positionId });
    },
  });
}
