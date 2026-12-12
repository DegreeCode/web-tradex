"use client";

import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { advanceSessionGeneration, apiData, buildQuery, clearIdempotencyKeys, csrfToken, deleteData, postData } from "../api";
import { clearNotificationReads } from "../notification-cache";
import { broadcastSessionRefresh } from "../session-sync";
import { setSignedIn } from "../session-mode";
import { updatePreferences } from "../preferences";
import type { Passkey, SessionList, User } from "../types";
import { closeSocket } from "../ws";

/**
 * The CSRF cookie is issued and cleared together with the session cookie, so
 * without it there is no session to ask about and a guest never calls /me.
 */
export function fetchMe(signal?: AbortSignal): Promise<User | null> {
  if (!csrfToken()) return Promise.resolve(null);
  return apiData<User>("/api/v1/me", { signal });
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) => fetchMe(signal),
    retry: false,
    staleTime: 60_000,
  });
}

export function sessionsQueryOptions() {
  return infiniteQueryOptions({
    queryKey: ["sessions"],
    queryFn: ({ pageParam, signal }) =>
      apiData<SessionList>(`/api/v1/me/sessions${buildQuery({ limit: 50, cursor: pageParam })}`, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor || null,
    staleTime: 15_000,
  });
}

export function useSessions() {
  return useInfiniteQuery(sessionsQueryOptions());
}

export function refreshSession(queryClient: QueryClient): void {
  advanceSessionGeneration();
  // Announce synchronously: navigation may unmount this provider before /me resolves.
  broadcastSessionRefresh();
  setSignedIn(false);
  void queryClient.cancelQueries({ queryKey: ["me"], exact: true }).then(async () => {
    await clearSessionCache(queryClient);
    await queryClient.resetQueries({ queryKey: ["me"], exact: true });
  });
}

export function usePasskeys(enabled = true) {
  return useQuery({
    queryKey: ["passkeys"],
    queryFn: ({ signal }) => apiData<Passkey[]>("/api/v1/me/passkeys", { signal }),
    enabled,
    staleTime: 15_000,
  });
}

export function useRevokeSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionIds: string[]) =>
      postData<{ revoked_count: number; current_revoked: boolean }>(
        "/api/v1/me/sessions/revoke",
        { session_ids: sessionIds },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
}

export function useRevokeAllSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      postData<{ revoked_count: number; current_revoked: boolean }>(
        "/api/v1/me/sessions/revoke-all",
        {},
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useDeletePasskey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (passkeyId: string) =>
      deleteData<{ status: string }>(`/api/v1/me/passkeys/${encodeURIComponent(passkeyId)}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["passkeys"] });
    },
  });
}

export function useRotateRecoveryKeys() {
  return useMutation({
    mutationFn: () =>
      postData<{ recovery_keys: string[] }>(
        "/api/v1/me/recovery-keys/rotate",
        {},
      ),
  });
}

/**
 * Drops everything cached under the current session except the observed auth
 * query, so the next account never sees the previous one's data.
 */
export async function clearSessionCache(queryClient: QueryClient): Promise<void> {
  const notMe = (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== "me";
  closeSocket("private");
  clearNotificationReads(queryClient);
  clearIdempotencyKeys();
  await queryClient.cancelQueries({ predicate: notMe });
  queryClient.removeQueries({ predicate: notMe });
  queryClient.getMutationCache().clear();
}

/** Reset existing observers when the browser switches directly to another account. */
export function resetSessionCache(queryClient: QueryClient): Promise<void> {
  closeSocket("private");
  clearNotificationReads(queryClient);
  clearIdempotencyKeys();
  queryClient.getMutationCache().clear();
  return queryClient.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => postData<{ status: string }>("/api/v1/auth/logout", {}),
    // A failed logout may leave the HttpOnly session cookie valid. Clearing the
    // local cache and showing the login screen then would be a fail-open on a
    // shared device, so only a confirmed sign-out changes local state.
    onSuccess: async () => {
      advanceSessionGeneration();
      setSignedIn(false);
      await queryClient.cancelQueries({ queryKey: ["me"], exact: true });
      queryClient.setQueryData(["me"], null);
      updatePreferences({ selectedAccount: undefined });
      await clearSessionCache(queryClient);
    },
  });
}
