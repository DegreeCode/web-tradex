import test from "node:test";
import assert from "node:assert/strict";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  applyTradeToCandlePage, advanceCandlePage, candleClockTimestamp, candleSnapshotFrom,
  candleSnapshotTo, compareTradeTimestamps, reconcileCandleSnapshot, type CandlePage,
  type BufferedCandleTrade,
} from "../src/lib/candle-data";
import { candleFetchTrades, candleTradeRuntimes, candleRuntime, reconcileCandleTradeSnapshot, retainCandleRuntime, updateCachedCandleQueries } from "../src/lib/candle-cache";
import { fetchCandleSnapshot } from "../src/lib/candle-query";
import type { Candle, PublicTrade } from "../src/lib/types";

const base = Date.parse("2026-10-14T15:00:00Z");
const at = (ms: number) => new Date(base + ms).toISOString();
const trade = (ms: number, sequence: number, price = "20"): PublicTrade => ({
  symbol: "REPLAY.M", side: "BUY", price, quantity: "2", credit: String(Number(price) * 2), fee: "0",
  timestamp: at(ms), sequence,
});
const empty = (): CandlePage => ({ data: [], page: { has_more: false, next_cursor: null } });
function apply(page: CandlePage, t: PublicTrade, count?: number): CandlePage {
  const result = applyTradeToCandlePage(page, "1s", 200, t, count);
  assert.equal(result.status, "updated");
  return { ...page, data: result.data! };
}
function rest(page: CandlePage): CandlePage {
  // The API sends OHLCV, not client trade-order metadata.
  return { ...page, data: page.data.map(c => ({ symbol: c.symbol, interval: c.interval, timestamp: c.timestamp,
    open: c.open, high: c.high, low: c.low, close: c.close, volume_shares: c.volume_shares,
    volume_credit: c.volume_credit, trade_count: c.trade_count })) };
}

test("leaving the last trade stream releases its replay history and reopening starts fresh", () => {
  const release = retainCandleRuntime("LIFETIME.M");
  const second = retainCandleRuntime("LIFETIME.M");
  const old = candleRuntime("LIFETIME.M");
  old.seenSequences.add(10);
  release();
  release();
  assert.equal(candleTradeRuntimes.get("LIFETIME.M"), old);
  second();
  assert.equal(candleTradeRuntimes.has("LIFETIME.M"), false);
  const reopened = retainCandleRuntime("LIFETIME.M");
  assert.equal(candleRuntime("LIFETIME.M").seenSequences.size, 0);
  reopened();
});

test("canceling a candle fetch aborts its transport and releases the replay buffer", async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  let transport: AbortSignal | null = null;
  t.mock.method(globalThis, "fetch", (_url: string, options: RequestInit) =>
    new Promise((_resolve, reject) => {
      transport = options.signal as AbortSignal;
      transport.addEventListener("abort", () => reject(transport!.reason), { once: true });
    }),
  );
  const controller = new AbortController();
  const pending = fetchCandleSnapshot(client, "CANCEL.M", "1m", 200, true, controller.signal);
  const key = JSON.stringify(["candles", "CANCEL.M", "1m", 200]);
  assert.equal(candleFetchTrades.has(key), true);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal((transport as unknown as AbortSignal).aborted, true);
  assert.equal(candleFetchTrades.has(key), false);
});

test("snapshot cutoff is conservative with ±2s skew and includes already applied server trades", () => {
  for (const skew of [-2000, 0, 2000]) {
    let current = apply(empty(), trade(100, 1));
    const to = candleSnapshotTo(current, base + 1000 + skew);
    assert.ok(compareTradeTimestamps(to, at(100)) > 0);
    assert.ok(compareTradeTimestamps(to, at(1000)) <= 0, "never acknowledge future server trades");
    current = reconcileCandleSnapshot(current, rest(current), "1s", to, [], undefined, candleClockTimestamp(base + 1000 + skew));
    current = apply(current, trade(500, 2, "30"));
    assert.equal(current.data[0].volume_shares, "4", "a delayed trade was not silently skipped");
    assert.equal(current.data[0].close, "30");
  }
});

test("refetch covers older ambiguous buckets and the entire unsynchronized range", () => {
  let current = apply(empty(), trade(100, 1));
  current.syncedThrough = at(200);
  current = apply(current, trade(2100, 3));
  assert.equal(candleSnapshotFrom(current, "1s"), at(0));
  assert.equal(candleSnapshotFrom(current, "1s", at(-1900)), at(-2000));
  const delayed = trade(1500, 2, "40");
  const fetched = rest(apply(current, delayed));
  const result = reconcileCandleSnapshot(current, fetched, "1s", at(2200), [delayed], at(0));
  assert.equal(result.data.find(c => c.timestamp === at(1000))?.close, "40");
  assert.equal(result.data.find(c => c.timestamp === at(1000))?.trade_count, 1);
});

test("exclusive-to replay sorts reverse arrivals, deduplicates and preserves nanoseconds", () => {
  const initial = apply(empty(), trade(100, 1));
  const to = at(500).replace(".500Z", ".500000500Z");
  const before = { ...trade(500, 2, "30"), timestamp: to.replace("500Z", "499Z") };
  const equal = { ...trade(500, 3, "40"), timestamp: to };
  const after = { ...trade(500, 4, "50"), timestamp: to.replace("500Z", "501Z") };
  const fetched = rest(apply(initial, before));
  const result = reconcileCandleSnapshot(initial, fetched, "1s", to, [after, equal, before, equal]);
  assert.deepEqual([result.data[0].open, result.data[0].close, result.data[0].volume_shares, result.data[0].trade_count],
    ["20", "50", "8", 4]);
  assert.equal(compareTradeTimestamps(before.timestamp, to), -1);
  assert.equal(compareTradeTimestamps(after.timestamp, to), 1);
});

test("nanosecond successor rolls into the next millisecond and next second", () => {
  for (const [timestamp, expected] of [
    [at(500).replace(".500Z", ".500999999Z"), at(501).replace("Z", "000000Z")],
    [at(999).replace(".999Z", ".999999999Z"), at(1000).replace("Z", "000000Z")],
  ]) {
    const current = apply(empty(), { ...trade(0, 1), timestamp });
    assert.equal(candleSnapshotTo(current, base), expected);
  }
});

test("late real corrections propagate through flats but stop at the next real candle", () => {
  let current = apply(empty(), trade(100, 1));
  current = apply(current, trade(3100, 3, "60"));
  current = advanceCandlePage(current, "1s", at(5000));
  current = apply(current, trade(900, 2, "40"));
  assert.deepEqual(current.data.map(c => c.close), ["60", "60", "60", "40", "40", "40"]);
});

test("ambiguous REST history retains recovery and records the bucket to repair", () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const key = ["candles", "REPLAY.M", "1s", 200];
  const current = rest(apply(apply(empty(), trade(100, 1)), trade(2100, 3)));
  client.setQueryData(key, current);
  const observer = new QueryObserver(client, { queryKey: key, queryFn: async () => current, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  try {
    assert.equal(updateCachedCandleQueries(client, "REPLAY.M", trade(900, 2)).needsRecovery, true);
    assert.equal(candleTradeRuntimes.get("REPLAY.M")?.recoveryFrom, at(900));
    assert.equal(candleSnapshotFrom(current, "1s", candleTradeRuntimes.get("REPLAY.M")?.recoveryFrom), at(0));
  } finally { unsubscribe(); client.clear(); candleTradeRuntimes.delete("REPLAY.M"); }
});

test("guest aggregate count survives an in-flight fetch buffer", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const key = ["candles", "REPLAY.M", "1s", 200];
  const current = rest(apply(empty(), trade(100, 1)));
  client.setQueryData(key, current);
  const observer = new QueryObserver(client, { queryKey: key, queryFn: async () => current, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  const pending: BufferedCandleTrade[] = [];
  candleFetchTrades.set(JSON.stringify(key), pending);
  let resolve!: (value: CandlePage) => void;
  try {
    const fetching = client.fetchQuery({ queryKey: key, staleTime: 0,
      queryFn: () => new Promise<CandlePage>(done => { resolve = done; }) });
    updateCachedCandleQueries(client, "REPLAY.M", trade(600, 8, "30"), 7);
    assert.equal(pending[0].candleTradeCount, 7);
    resolve(reconcileCandleSnapshot(current, current, "1s", at(500), pending));
    await fetching;
    assert.equal(client.getQueryData<CandlePage>(key)?.data[0].trade_count, 8);
  } finally { unsubscribe(); client.clear(); candleFetchTrades.delete(JSON.stringify(key)); }
});

for (const phase of ["before", "during", "after"] as const) {
  test(`initial WS snapshot ${phase} REST preserves the bootstrap tail without another request`, () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = ["candles", "REPLAY.M", "1s", 200];
    const runtime = candleRuntime("REPLAY.M");
    const first = trade(100, 1), second = trade(600, 2, "30");
    const initial = { ...rest(apply(empty(), first)), syncedThrough: at(500) };
    let fetches = 0;
    client.setQueryData(key, initial);
    const observer = new QueryObserver(client, { queryKey: key, staleTime: Infinity,
      queryFn: async () => { fetches++; return initial; } });
    const unsubscribe = observer.subscribe(() => {});
    try {
      if (phase === "during") {
        const pending: BufferedCandleTrade[] = [];
        candleFetchTrades.set(JSON.stringify(key), pending);
        reconcileCandleTradeSnapshot(client, "REPLAY.M", [second, first], 150, runtime);
        assert.equal(pending.length, 2);
        client.setQueryData(key, reconcileCandleSnapshot(initial, initial, "1s", at(500), pending));
      } else if (phase === "before") {
        client.removeQueries({ queryKey: key });
        reconcileCandleTradeSnapshot(client, "REPLAY.M", [second, first], 150, runtime);
        const to = candleSnapshotTo(undefined, base, runtime.latestTradeTimestamp);
        assert.ok(compareTradeTimestamps(to, second.timestamp) > 0);
        client.setQueryData(key, reconcileCandleSnapshot(undefined, rest(apply(apply(empty(), first), second)), "1s", to, []));
      } else {
        reconcileCandleTradeSnapshot(client, "REPLAY.M", [second, first], 150, runtime);
      }
      const result = client.getQueryData<CandlePage>(key)!;
      assert.equal(result.data[0].trade_count, 2);
      assert.equal(result.data[0].close, "30");
      assert.equal(fetches, 0);
    } finally {
      unsubscribe(); client.clear(); candleFetchTrades.delete(JSON.stringify(key)); candleTradeRuntimes.delete("REPLAY.M");
    }
  });
}

test("a repeated WS snapshot does not double-count live trades", () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const key = ["candles", "REPLAY.M", "1s", 200];
  const runtime = candleRuntime("REPLAY.M");
  const first = trade(100, 1);
  const initial = apply(empty(), first);
  client.setQueryData(key, initial);
  const observer = new QueryObserver(client, { queryKey: key, queryFn: async () => initial, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  try {
    runtime.snapshotReady = true;
    reconcileCandleTradeSnapshot(client, "REPLAY.M", [first], 150, runtime);
    assert.equal(client.getQueryData<CandlePage>(key)?.data[0].trade_count, 1);
  } finally { unsubscribe(); client.clear(); candleTradeRuntimes.delete("REPLAY.M"); }
});

test("a 150-trade poll in a single bucket copies the 5,000-row window only once", (t) => {
  const client = new QueryClient();
  const key = ["candles", "REPLAY.M", "1s", 200];
  const runtime = candleRuntime("REPLAY.M");
  let copies = 0;
  class Window extends Array<Candle> {
    override slice(start?: number, end?: number) {
      copies++;
      return super.slice(start, end);
    }
  }
  const rows = new Window();
  const seed = rest(apply(empty(), trade(10, 1))).data[0];
  for (let i = 0; i < 5000; i++) rows.push({ ...seed, timestamp: at(-1000 * i) });
  const current = { ...empty(), data: rows, syncedThrough: at(100) };
  const observer = new QueryObserver(client, { queryKey: key, initialData: current,
    structuralSharing: false, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  t.after(() => { unsubscribe(); client.clear(); candleTradeRuntimes.delete("REPLAY.M"); });
  const trades = Array.from({ length: 150 }, (_, i) => trade(100 + i, i + 2, String(i + 30)));
  reconcileCandleTradeSnapshot(client, "REPLAY.M", trades.reverse(), 150, runtime);
  const result = client.getQueryData<CandlePage>(key)!;
  assert.deepEqual([result.data[0].open, result.data[0].close, result.data[0].trade_count,
    result.data[0].volume_shares], ["20", "179", 151, "302"]);
  assert.deepEqual(rows[0], seed, "the previous cache stays immutable");
  assert.equal(result.data[1], rows[1]);
  assert.equal(copies, 1);
});

test("a client behind the server cannot refetch away an already-applied live trade", () => {
  let current = apply(empty(), trade(100, 1));
  current = apply(current, trade(900, 2, "30"));
  const to = candleSnapshotTo(current, base + 1000 - 2000);
  assert.ok(compareTradeTimestamps(to, at(900)) > 0, "REST must include the latest existing live observation");
  const result = reconcileCandleSnapshot(current, rest(current), "1s", to, []);
  assert.equal(result.data[0].trade_count, 2);
  assert.equal(result.data[0].close, "30");
});

test("a REST cutoff still includes the last WS execution after PostgreSQL microsecond encoding", () => {
  const first = apply(empty(), trade(100, 1));
  const last = { ...trade(900, 2, "30"), timestamp: at(900).replace(".900Z", ".900123Z") };
  const current = apply(first, last);
  const to = candleSnapshotTo(current, base);
  // Core binds timestamptz with pgx, which truncates fractional microseconds.
  const dbBound = to.replace(/\.(\d{6})\d+Z$/, ".$1Z");
  const covered = compareTradeTimestamps(last.timestamp, dbBound) < 0 ? current : first;
  const result = reconcileCandleSnapshot(current, rest(covered), "1s", to, []);
  assert.equal(result.data[0].trade_count, 2);
  assert.equal(result.data[0].close, "30");
  assert.equal(dbBound, at(900).replace(".900Z", ".900124Z"));
});

test("a truncated initial snapshot requests recovery only when its replay prefix is missing", async () => {
  for (const cutoff of [500, 800]) {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = ["candles", "REPLAY.M", "1s", 200];
    const runtime = candleRuntime("REPLAY.M");
    const initial = { ...rest(apply(empty(), trade(100, 1))), syncedThrough: at(cutoff) };
    client.setQueryData(key, initial);
    let fetches = 0;
    const observer = new QueryObserver(client, { queryKey: key, staleTime: Infinity,
      queryFn: async () => { fetches++; return initial; } });
    const unsubscribe = observer.subscribe(() => {});
    try {
      reconcileCandleTradeSnapshot(client, "REPLAY.M", [trade(600, 2), trade(900, 3)], 2, runtime);
      await new Promise<void>(done => setImmediate(done));
      assert.equal(fetches, cutoff === 500 ? 1 : 0);
    } finally { unsubscribe(); client.clear(); candleTradeRuntimes.delete("REPLAY.M"); }
  }
});

test("OHLC follows backend sequence even when server timestamps move backwards", () => {
  let current = apply(empty(), trade(900, 1, "20"));
  current = apply(current, trade(100, 2, "30"));
  assert.deepEqual([current.data[0].open, current.data[0].close], ["20", "30"]);
  assert.ok(compareTradeTimestamps(candleSnapshotTo(current, base), at(900)) > 0,
    "the cutoff includes the maximum timestamp, not just the last sequence");
});

test("guest ticker daily count reset still advances the approximate close", () => {
  let current = apply(empty(), trade(100, 9999, "20"), 1);
  current = apply(current, trade(900, 1, "30"), 1);
  assert.deepEqual([current.data[0].open, current.data[0].close, current.data[0].trade_count], ["20", "30", 2]);
});

test("a truncated snapshot buffered during REST recovers only an uncovered prefix", () => {
  for (const cutoff of [500, 800]) {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = ["candles", "REPLAY.M", "1s", 200];
    const runtime = candleRuntime("REPLAY.M");
    const initial = { ...rest(apply(empty(), trade(100, 1))), syncedThrough: at(cutoff) };
    client.setQueryData(key, initial);
    let fetches = 0;
    const observer = new QueryObserver(client, { queryKey: key, staleTime: Infinity,
      queryFn: async () => { fetches++; return initial; } });
    const unsubscribe = observer.subscribe(() => {});
    const pending = Object.assign([] as BufferedCandleTrade[], { syncedThrough: at(cutoff) });
    candleFetchTrades.set(JSON.stringify(key), pending);
    try {
      reconcileCandleTradeSnapshot(client, "REPLAY.M", [trade(600, 2), trade(900, 3)], 2, runtime);
      assert.equal(runtime.pendingSequences.size, cutoff === 500 ? 1 : 0);
      assert.equal(pending.length, 2);
      assert.equal(fetches, 0, "the fetch owner finishes before deciding whether recovery is needed");
    } finally {
      unsubscribe(); client.clear(); candleTradeRuntimes.delete("REPLAY.M"); candleFetchTrades.delete(JSON.stringify(key));
    }
  }
});

test("REST recovery keeps every real candle across more than one live window", async (t) => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  t.after(() => client.clear());
  t.mock.method(Date, "now", () => base + 5_504_000);
  const key = ["candles", "REPLAY.M", "1s", 500];
  const current = { ...rest(apply(empty(), trade(100, 0))), page: { has_more: true, next_cursor: "earlier" } };
  client.setQueryData(key, current);
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const newest = 5500 - requests * 500;
    requests++;
    return Response.json({
      data: Array.from({ length: 500 }, (_, index) => ({ ...current.data[0], timestamp: at((newest - index) * 1000) })),
      page: { has_more: requests < 11, next_cursor: requests < 11 ? `page-${requests}` : null },
    });
  });
  const result = await fetchCandleSnapshot(client, "REPLAY.M", "1s", 500, true, new AbortController().signal);
  assert.equal(requests, 11);
  assert.equal(result.data.length, 5000);
  const real = [...result.data, ...result.history ?? []].filter(candle => !candle.synthetic);
  assert.equal(real.length, 5501);
  assert.equal(real.at(-1)?.timestamp, at(0));
  assert.ok(real.some(candle => candle.timestamp === at(1000)), "the final recovery page survives");
  assert.deepEqual(result.page, current.page, "newest-end recovery keeps the older-history cursor");
});

test("a clock-only window still recovers every page since the last archived trade", async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  t.mock.method(Date, "now", () => base + 5_503_000);
  const initial = { ...rest(apply(empty(), trade(100, 0))), syncedThrough: at(500),
    page: { has_more: true, next_cursor: "older-history" } };
  const current = advanceCandlePage(initial, "1s", at(5_500_000));
  assert.ok(current.data.every(row => row.synthetic));
  client.setQueryData(["candles", "REPLAY.M", "1s", 2], current);
  const requests: URLSearchParams[] = [];
  const rows = [5500, 5499, 5498, 0].map(second => ({ ...initial.data[0], timestamp: at(second * 1000) }));
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const params = new URL(input).searchParams;
    requests.push(params);
    const more = !params.has("cursor");
    return Response.json({ data: more ? rows.slice(0, 2) : rows.slice(2),
      page: { has_more: more, next_cursor: more ? "next" : null } });
  });
  const result = await fetchCandleSnapshot(client, "REPLAY.M", "1s", 2, true, new AbortController().signal);
  assert.deepEqual([...result.data, ...result.history ?? []].filter(row => !row.synthetic), rows);
  assert.deepEqual(result.page, initial.page);
  assert.deepEqual(requests.map(params => [params.get("from"), params.get("cursor")]),
    [[at(0), null], [at(0), "next"]]);
});

test("a repeated candle cursor rejects an incomplete recovery and preserves its retry boundary", async (t) => {
  const client = new QueryClient();
  const key = ["candles", "REPLAY.M", "1s", 200];
  const current = { ...rest(apply(empty(), trade(100, 1))), syncedThrough: at(500) };
  client.setQueryData(key, current);
  const runtime = candleRuntime("REPLAY.M");
  runtime.recoveryFrom = at(100);
  t.after(() => { client.clear(); candleTradeRuntimes.delete("REPLAY.M"); });
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    data: current.data, page: { has_more: true, next_cursor: "stuck" },
  }));
  await assert.rejects(fetchCandleSnapshot(client, "REPLAY.M", "1s", 200, true, new AbortController().signal),
    { code: "INVALID_RESPONSE" });
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(runtime.recoveryFrom, at(100));
  assert.equal(client.getQueryData(key), current);
  assert.equal(candleFetchTrades.has(JSON.stringify(key)), false);
});

test("one cache scan updates every active candle query and leaves inactive candles untouched", (t) => {
  const count = 16;
  const client = new QueryClient();
  t.after(() => client.clear());
  for (let i = 0; i < 100; i++) client.setQueryData(["unrelated", i], i);
  const initial = rest(apply(empty(), trade(100, 1)));
  for (let i = 0; i < count; i++) {
    const observer = new QueryObserver(client, {
      queryKey: ["candles", "REPLAY.M", "1s", 100 + i],
      initialData: initial, staleTime: Infinity,
    });
    t.after(observer.subscribe(() => {}));
  }
  const inactive = ["candles", "REPLAY.M", "1s", 500];
  client.setQueryData(inactive, initial);
  const all = t.mock.method(client.getQueryCache(), "findAll");
  const exact = t.mock.method(client.getQueryCache(), "find");
  assert.deepEqual(updateCachedCandleQueries(client, "REPLAY.M", trade(300, 2)), { updated: true, needsRecovery: false });
  assert.equal(all.mock.callCount(), 1);
  assert.equal(exact.mock.callCount(), 0);
  for (let i = 0; i < count; i++) {
    assert.equal(client.getQueryData<CandlePage>(["candles", "REPLAY.M", "1s", 100 + i])?.data[0].trade_count, 2);
  }
  assert.equal(client.getQueryData(inactive), initial);
});
