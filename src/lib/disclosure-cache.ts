import { replaceEqualDeep, type InfiniteData, type QueryClient } from "@tanstack/react-query";

import { metadataFor } from "./metadata/lookup";
import { readSymbolMetadataCache, type SymbolMetadataCache } from "./symbol-metadata";
import type { Disclosure, MarketSymbol, Page } from "./types";

type Listing = Pick<MarketSymbol, "symbol" | "listing_sequence" | "listed_at">;
const listingsByClient = new WeakMap<QueryClient, Map<string, Listing>>();

export function mergeDisclosurePage(
  queryClient: QueryClient, page: Page<Disclosure>, incoming: Disclosure[], symbol?: string, type?: string,
): Page<Disclosure> {
  const data = currentDisclosures(queryClient, page.data, symbol);
  const oldest = data.at(-1)?.occurred_at;
  const rows = new Map(data.map((row) => [row.disclosure_id, row]));
  let changed = data.length !== page.data.length;
  for (const row of incoming) {
    if (symbol && row.symbol !== symbol || type && row.type !== type) continue;
    // Older rows belong to cursor pagination, not the live head of the list.
    if (oldest && Date.parse(row.occurred_at) < Date.parse(oldest)) continue;
    const existing = rows.get(row.disclosure_id);
    const merged = replaceEqualDeep(existing, row);
    if (merged === existing) continue;
    rows.set(row.disclosure_id, merged);
    changed = true;
  }
  if (!changed) return page;
  return { ...page, data: [...rows.values()].sort((a, b) =>
    Date.parse(b.occurred_at) - Date.parse(a.occurred_at) || b.disclosure_id.localeCompare(a.disclosure_id),
  ) };
}

/** Server reads are scoped to a listing; cached socket rows must be too. */
export function currentDisclosures(
  queryClient: QueryClient, rows: Disclosure[], symbol?: string,
): Disclosure[] {
  const known = listingsByClient.get(queryClient);
  const persisted = readSymbolMetadataCache();
  const current = rows.filter((row) => {
    const key = row.symbol || symbol || "";
    const local = known?.get(key);
    const stored = metadataFor(persisted, key);
    const listing = stored && (!local || stored.listing_sequence > local.listing_sequence) ? stored : local;
    if (!listing) return true;
    const listedAt = Date.parse(listing.listed_at);
    return !Number.isFinite(listedAt) || Date.parse(row.occurred_at) >= listedAt;
  });
  return current.length === rows.length ? rows : current;
}

/** Drop previous-listing rows and restart pagination when metadata catches up. */
export function reconcileDisclosureListings(
  queryClient: QueryClient, symbols: Listing[], priorCache?: SymbolMetadataCache | null,
): ReadonlySet<string> {
  let known = listingsByClient.get(queryClient);
  if (!known) {
    known = new Map();
    listingsByClient.set(queryClient, known);
  }
  const relisted = new Set<string>();
  for (const symbol of symbols) {
    // The first validation can replace persisted metadata before this client
    // records any listings. Later validations must prefer the live history.
    const previous = known.get(symbol.symbol) ?? metadataFor(priorCache ?? null, symbol.symbol);
    if (previous && previous.listing_sequence > symbol.listing_sequence) continue;
    if (previous && previous.listing_sequence < symbol.listing_sequence) relisted.add(symbol.symbol);
    known.set(symbol.symbol, symbol);
  }

  const live = queryClient.getQueryData<Disclosure[]>(["public-disclosures"]);
  if (live) {
    const current = currentDisclosures(queryClient, live);
    if (current.length !== live.length) queryClient.setQueryData(["public-disclosures"], current);
  }
  for (const [key, cached] of queryClient.getQueriesData<InfiniteData<Page<Disclosure>>>({ queryKey: ["disclosures"] })) {
    const symbol = key[1] === "all" ? undefined : key[1] as string;
    const changed = symbol ? relisted.has(symbol) : relisted.size > 0;
    if (!cached?.pages.length) {
      // An initial request can still return the previous listing's cursor.
      if (changed) void queryClient.resetQueries({ queryKey: key, exact: true });
      continue;
    }
    const pages = cached.pages.map((page) => ({ ...page, data: currentDisclosures(queryClient, page.data, symbol) }));
    if (!changed && pages.every((page, index) => page.data.length === cached.pages[index].data.length)) continue;

    // Cancel before writing, since cancellation can restore the previous data.
    void queryClient.cancelQueries({ queryKey: key, exact: true });
    queryClient.setQueryData(key, {
      pages: [{ ...pages[0], page: { has_more: false, next_cursor: null } }],
      pageParams: [null],
    });
    void queryClient.invalidateQueries({ queryKey: key, exact: true });
  }
  return relisted;
}
