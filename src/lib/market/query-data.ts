import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** A successful identical frame can still recover an errored or invalidated query. */
export function updateMarketData<T>(
  client: QueryClient, key: QueryKey, merge: (previous: T | undefined) => T | undefined,
): void {
  const state = client.getQueryState<T>(key);
  const next = merge(state?.data);
  if (next !== undefined && (next !== state?.data || state.isInvalidated || state.status === "error")) {
    client.setQueryData(key, next);
  }
}

const initialized = new WeakSet<QueryClient>();

/** List reducers already preserve row identity. Also configure clients seeded before their first frame. */
export function configureMarketLists(client: QueryClient): void {
  if (initialized.has(client)) return;
  for (const key of ["ticker-cache", "instruments"]) {
    const queryKey = [key];
    client.setQueryDefaults(queryKey, { ...client.getQueryDefaults(queryKey), structuralSharing: false });
    const query = client.getQueryCache().get(client.defaultQueryOptions({ queryKey }).queryHash);
    if (query) query.setOptions({ ...query.options, structuralSharing: false });
  }
  initialized.add(client);
}
