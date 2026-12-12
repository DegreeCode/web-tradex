import test from "node:test";
import assert from "node:assert/strict";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { applySymbolTradeFrame, fetchSymbolTrades } from "../src/lib/hooks/trades";
import { candleRuntime, candleTradeRuntimes, requestCandleRecovery, retainCandleRuntime } from "../src/lib/candle-cache";
import { fetchCandleSnapshot } from "../src/lib/candle-query";
import type { CandlePage } from "../src/lib/candle-data";
import type { Instrument, MarketSymbol, PublicTrade, Ticker } from "../src/lib/types";
import { applyPolledTickers, applyTickers } from "../src/lib/hooks/tickers";
import { setSignedIn } from "../src/lib/session-mode";
import { closeSocket, getSocket } from "../src/lib/ws";
import { mockSockets } from "./ws-fakes";

const symbol = "STREAM.M";
const trade = (sequence: number): PublicTrade => ({
  symbol, sequence, side: "BUY", price: String(sequence), quantity: "1", credit: String(sequence), fee: "0",
  timestamp: `2026-10-14T15:00:${String(sequence).padStart(2, "0")}Z`,
});
const frame = (type: "snapshot" | "update", data: PublicTrade[] | PublicTrade) =>
  ({ type, stream: `trades:${symbol}`, seq: 1, version: 1, data });
const key = ["candles", symbol, "1m", 200];
const empty = (): CandlePage => ({ data: [], syncedThrough: "2026-10-14T15:00:00Z", page: { next_cursor: null, has_more: false } });
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a polled ticker cannot roll back a recovered stream or publish after cancellation", async (t) => {
  const client = new QueryClient();
  const instances = mockSockets(t);
  t.after(() => { closeSocket("public"); setSignedIn(false); client.clear(); });
  setSignedIn(true);
  const socket = getSocket("public");
  const row = { symbol, last_price: "1" } as Instrument;
  const signal = new AbortController().signal;
  applyPolledTickers(client, [row], signal);
  assert.deepEqual(client.getQueryData(["ticker-cache"]), [row]);
  socket.subscribe("tickers");
  await settle();
  instances[0].onopen?.();
  const live = { ...row, last_price: "2" };
  applyTickers(client, [live], true);
  applyPolledTickers(client, [row], signal);
  assert.deepEqual(client.getQueryData(["ticker-cache"]), [live]);
  socket.unsubscribe("tickers");
  applyPolledTickers(client, [row], AbortSignal.abort());
  assert.deepEqual(client.getQueryData(["ticker-cache"]), [live]);
  applyPolledTickers(client, [row], signal);
  assert.deepEqual(client.getQueryData(["ticker-cache"]), [row]);
});

test("a full 50-trade WS snapshot can require candle recovery even with a REST limit of 150", async (t) => {
  const client = new QueryClient();
  const release = retainCandleRuntime(symbol);
  let fetches = 0;
  const observer = new QueryObserver(client, {
    queryKey: key, initialData: empty(), staleTime: Infinity,
    queryFn: async () => { fetches++; return empty(); },
  });
  const off = observer.subscribe(() => {});
  t.after(() => { off(); release(); client.clear(); });
  const rows = Array.from({ length: 50 }, (_, index) => trade(51 - index));
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", rows));
  await settle();
  assert.equal(fetches, 1);
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", rows));
  await settle();
  assert.equal(fetches, 1, "an already reconciled snapshot does not trigger another fetch");
  assert.equal(client.getQueryData<{ data: PublicTrade[] }>(["symbol-trades", symbol, 150])?.data.length, 50);
});

test("a repeated snapshot during recovery cannot cancel a missing trade prefix", async (t) => {
  const client = new QueryClient();
  const release = retainCandleRuntime(symbol);
  const runtime = candleRuntime(symbol);
  t.mock.method(Date, "now", () => Date.parse("2026-10-14T15:00:03Z"));
  const complete = {
    symbol, interval: "1m", timestamp: "2026-10-14T15:00:00.000Z",
    open: "1", high: "51", low: "1", close: "51",
    volume_shares: "51", volume_credit: "1326", trade_count: 51,
  };
  let finish!: (response: Response) => void;
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
    if (!new URL(url).searchParams.has("from")) return new Promise<Response>(resolve => { finish = resolve; });
    return Response.json({ data: [complete], page: empty().page });
  });
  const observer = new QueryObserver(client, {
    queryKey: key, initialData: empty(), staleTime: Infinity,
    queryFn: ({ signal }) => fetchCandleSnapshot(client, symbol, "1m", 200, true, signal),
  });
  const off = observer.subscribe(() => {});
  t.after(() => { off(); release(); client.clear(); });
  requestCandleRecovery(client, symbol, runtime);
  const rows = Array.from({ length: 50 }, (_, index) => trade(51 - index));
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", rows));
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", rows));
  finish(Response.json(empty()));
  await settle();
  assert.equal(fetch.mock.callCount(), 2, "the first snapshot did not cover sequence 1, so recover once more");
  assert.deepEqual(client.getQueryData<CandlePage>(key)?.data, [complete]);
  assert.equal(runtime.pendingSequences.size, 0);
});

test("a newly joined trade snapshot supersedes an earlier live price overlay", (t) => {
  const client = new QueryClient();
  const release = retainCandleRuntime(symbol);
  t.after(() => { release(); client.clear(); });
  const detail = ["instrument", symbol];
  const instrument = { symbol, last_price: "1" } as Instrument;
  client.setQueryData(detail, instrument);
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", [trade(1)]));
  applySymbolTradeFrame(client, symbol, 150, frame("update", trade(2)));
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", [trade(3), trade(2), trade(1)]));
  assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "3");
  applyTickers(client, [{ ...instrument, last_price: "3" }]);
  assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "3");
});

test("a live trade masks slower tickers only until the last chart closes", (t) => {
  const client = new QueryClient();
  const first = retainCandleRuntime(symbol);
  const last = retainCandleRuntime(symbol);
  t.after(() => { first(); last(); client.clear(); });
  const detail = ["instrument", symbol];
  const instrument = { symbol, last_price: "1" } as Instrument;
  client.setQueryData(detail, instrument);
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", [trade(1)]));
  applySymbolTradeFrame(client, symbol, 150, frame("update", trade(2)));
  first();
  applyTickers(client, [instrument]);
  assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "2");
  last();
  applyTickers(client, [{ ...instrument, last_price: "3" }]);
  assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "3");
});

test("a trade sequence gap requests a snapshot and resumes without reconnecting", async (t) => {
  const client = new QueryClient();
  const release = retainCandleRuntime(symbol);
  const instances = mockSockets(t);
  const socket = getSocket("public");
  const off = socket.onFrame(frame => applySymbolTradeFrame(client, symbol, 150, frame));
  t.after(() => { off(); release(); client.clear(); closeSocket("public"); });
  socket.subscribe(`trades:${symbol}`);
  await settle();
  const transport = instances[0];
  transport.onopen?.();
  transport.emitFrame(frame("snapshot", [trade(1)]));
  transport.emitFrame({ ...frame("update", trade(3)), seq: 2, version: 2 });
  assert.equal(candleRuntime(symbol).awaitingSnapshotRecovery, true);
  assert.deepEqual(transport.sent.slice(-2), [
    { op: "unsubscribe", channel: `trades:${symbol}` },
    { op: "subscribe", channel: `trades:${symbol}` },
  ]);
  transport.emitFrame({ ...frame("update", trade(4)), seq: 3, version: 3 });
  assert.equal(candleRuntime(symbol).lastSequence, undefined, "updates wait for the requested snapshot");
  transport.emitFrame({ ...frame("snapshot", [trade(3), trade(2), trade(1)]), seq: 3, version: 3 });
  transport.emitFrame({ ...frame("update", trade(4)), seq: 4, version: 4 });
  assert.equal(candleRuntime(symbol).lastSequence, 4);
  assert.equal(candleRuntime(symbol).awaitingSnapshotRecovery, false);
  assert.equal(socket.getStatus(), "open");
  assert.equal(transport.closeCount, 0);
});

test("REST trade polls keep candles live once per sequence and stop merging when WS returns", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = new QueryClient();
  const release = retainCandleRuntime(symbol);
  const observer = new QueryObserver(client, { queryKey: key, queryFn: async () => empty(), staleTime: Infinity });
  const off = observer.subscribe(() => {});
  await observer.refetch();
  let rows = [trade(1)];
  let pendingResponse: Promise<Response> | undefined;
  const response = () => Response.json({ data: rows, page: { has_more: false, next_cursor: null } });
  t.mock.method(globalThis, "fetch", async () => pendingResponse ?? response());
  const instances = mockSockets(t);
  t.after(() => { off(); release(); closeSocket("public"); client.clear(); });
  const poll = () => fetchSymbolTrades(client, symbol, 150);
  const count = () => client.getQueryData<CandlePage>(key)?.data[0]?.trade_count;
  await poll();
  assert.equal(count(), 1, "first offline REST trade reaches candles");
  await poll();
  assert.equal(count(), 1);
  rows = [trade(3), trade(2), trade(1)];
  await poll();
  assert.equal(count(), 3);
  rows = [trade(4), trade(3), trade(2)];
  await poll();
  assert.equal(count(), 4);
  let completePoll!: (response: Response) => void;
  pendingResponse = new Promise(resolve => { completePoll = resolve; });
  const latePoll = poll();
  const socket = getSocket("public");
  socket.subscribe(`trades:${symbol}`);
  await settle();
  instances[0].onopen?.();
  applySymbolTradeFrame(client, symbol, 150, frame("snapshot", rows));
  assert.equal(count(), 4, "returning WS snapshot does not recount polled trades");
  rows = [trade(5), ...rows];
  completePoll(response());
  await latePoll;
  pendingResponse = undefined;
  assert.equal(count(), 4, "a late REST completion cannot update live WS candles");
  applySymbolTradeFrame(client, symbol, 150, frame("update", trade(5)));
  assert.equal(count(), 5);
  instances[0].close();
  rows = [trade(6), trade(5), trade(4)];
  await poll();
  await poll();
  assert.equal(count(), 6, "a second outage preserves WS and REST sequence deduplication");
});

for (const initialSync of [false, true]) {
  test(`a new listing starts a fresh chart, trades and prices (initial sync: ${initialSync})`, async (t) => {
    const { applySymbolMetadataCache, applySymbolMetadataDelta, composeInstrument } = await import("../src/lib/market-cache");
    const client = new QueryClient();
    const names = initialSync ? [symbol, "SECOND.M"] : [symbol];
    const metadata = (sequence: number) => ({
      schema_version: 3 as const, next_since_version: String(sequence), saved_at: sequence,
      symbols: names.map(symbol => ({
        symbol, name: "Stream", description: "", tags: [], state: "TRADING", version: String(sequence),
        total_supply: "100", circulating_supply: "90", locked_supply: "10",
        halt_reason: null, halted_at: null, halted_until: null, updated_at: "2026-10-13T00:00:00Z",
        listed_at: `2026-10-1${sequence}T00:00:00Z`, listing_sequence: sequence,
      } satisfies MarketSymbol)),
    });
    const first = metadata(1);
    const next = metadata(2);
    // On a return visit, the persisted list can be on screen before the
    // first validation establishes a listing history for this QueryClient.
    if (initialSync) client.setQueryData(["instruments"], first.symbols.map(row => composeInstrument(row)));
    else applySymbolMetadataCache(client, first);
    setSignedIn(true);
    const release = retainCandleRuntime(symbol);
    const instances = mockSockets(t);
    const socket = getSocket("public");
    const off = socket.onFrame(event => {
      if (event.stream === "tickers") applyTickers(client, event.data as Ticker[], event.type === "snapshot");
      else applySymbolTradeFrame(client, symbol, 150, event);
    });
    t.after(() => { off(); release(); closeSocket("public"); setSignedIn(false); client.clear(); });
    socket.subscribe("tickers");
    socket.subscribe(`trades:${symbol}`);
    await settle();
    const transport = instances[0];
    transport.onopen?.();
    const subscribed = transport.sent.length;
    const detail = ["instrument", symbol];
    client.setQueryData(detail, composeInstrument(first.symbols[0]));
    transport.emitFrame(frame("snapshot", [trade(49)]));
    // The new ticker can arrive before metadata. An unchanged price will not
    // be present in subsequent deltas, so the new snapshot must restore it.
    const tickerFrame = { stream: "tickers", type: "snapshot", seq: 1, version: 1,
      data: names.map(symbol => ({
        symbol, last_price: "42", curve_spot_price: "45", market_value: "4500", holder_count: 1,
        open: "42", high: "42", low: "42", volume_shares: "1", volume_credit: "42",
        change_ppm: 0, trade_count: 1, window_start: "2026-10-12T00:00:00Z",
      } satisfies Ticker)) };
    transport.emitFrame(tickerFrame);
    assert.equal(client.getQueryData<Instrument>(detail)?.curve_spot_price, "45");
    const oldRuntime = candleRuntime(symbol);
    assert.ok(oldRuntime.seenSequences.has(49));
    const earlier = { ...empty(), page: { next_cursor: "previous-listing", has_more: true } };
    client.setQueryData(key, earlier);
    client.setQueryData(["candles", "OTHER.M", "1m", 200], earlier);
    applySymbolMetadataDelta(client, first, next);
    applySymbolMetadataCache(client, next);
    assert.equal(client.getQueryData(key), undefined);
    assert.equal(client.getQueryData(["symbol-trades", symbol, 150]), undefined);
    assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "0");
    assert.equal(client.getQueryData<Instrument[]>(["instruments"])?.[0].last_price, "0");
    assert.equal(client.getQueryData(["candles", "OTHER.M", "1m", 200]), earlier);
    assert.equal(candleRuntime(symbol).seenSequences.size, 0);
    assert.deepEqual(transport.sent.slice(subscribed), [
      { op: "unsubscribe", channel: "tickers" }, { op: "subscribe", channel: "tickers" },
      { op: "unsubscribe", channel: `trades:${symbol}` }, { op: "subscribe", channel: `trades:${symbol}` },
    ]);
    transport.emitFrame(tickerFrame);
    assert.equal(client.getQueryData<Instrument>(detail)?.curve_spot_price, "45");
    assert.deepEqual(client.getQueryData<Instrument[]>(["instruments"])?.map(row => row.curve_spot_price),
      names.map(() => "45"));
    transport.emitFrame(frame("snapshot", [trade(1)]));
    assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "1");
    applySymbolMetadataDelta(client, first, next);
    applySymbolMetadataCache(client, metadata(2));
    assert.equal(transport.sent.length, subscribed + 4, "another refresh of the same listing preserves the new trades");
    assert.equal(client.getQueryData<Instrument>(detail)?.last_price, "1");
    release();
    assert.equal(candleTradeRuntimes.has(symbol), false, "the last chart release still frees the runtime");
  });
}
