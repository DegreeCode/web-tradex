import test from "node:test";
import assert from "node:assert/strict";
import { buildHolding, summarizeHoldings, valuationChange, type AccountHolding } from "../src/lib/holdings";
import { fmtCredit } from "../src/lib/format";
import type { Instrument, Position } from "../src/lib/types";

const position: Position = {
  symbol: "AAA.M",
  name: "AAA",
  available_quantity: "8",
  locked_quantity: "0",
  total_quantity: "8",
  average_cost_basis: "1",
  cost_basis: "8",
  realized_pnl: "0",
};

test("missing and placeholder quotes do not report a complete investment loss", () => {
  for (const price of [undefined, "0", "0.00000000", "invalid"]) {
    const instruments = new Map<string, Instrument>();
    if (price !== undefined) instruments.set(position.symbol, { curve_spot_price: price } as Instrument);
    const holding = buildHolding(position, instruments);
    assert.equal(holding.value, null);
    assert.equal(holding.changePct, null);
  }
});

test("available quotes value all holdings while profit rates need a cost basis", () => {
  const instrument = { curve_spot_price: "1.25" } as Instrument;
  const instruments = new Map([[position.symbol, instrument]]);
  const holding = buildHolding(position, instruments);
  assert.equal(holding.value, 10);
  assert.equal(holding.changePct, 25);
  assert.equal(holding.instrument, instrument);
  assert.equal(buildHolding({ ...position, cost_basis: "0" }, instruments).changePct, null);
});

test("an exactly flat investment stays flat at decimal prices", () => {
  const holding = buildHolding({ ...position, total_quantity: "3", cost_basis: "0.30" },
    new Map([[position.symbol, { curve_spot_price: "0.1" } as Instrument]]));
  assert.equal(holding.value, 0.3);
  assert.equal(holding.changePct, 0);
});

test("holding values are rounded for display only after multiplying both eight-place decimals", () => {
  const holding = buildHolding({ ...position, total_quantity: "0.99999999" },
    new Map([[position.symbol, { curve_spot_price: "0.00500000" } as Instrument]]));
  assert.equal(holding.valueCredit, "0.00499999995");
  assert.equal(fmtCredit(holding.valueCredit, 2), "0");
});

test("holdings accumulate exact gains across accounts even when their total exceeds number precision", () => {
  const rows: AccountHolding[] = [];
  const large = { ...position, total_quantity: "100000000", cost_basis: "9999999999999999.99" };
  const small = { ...position, symbol: "BBB.M", total_quantity: "0.5", cost_basis: "0.035" };
  const instruments = new Map([
    [large.symbol, { curve_spot_price: "100000000" } as Instrument],
    [small.symbol, { curve_spot_price: "0.1" } as Instrument],
  ]);
  const portfolios = [
    { account_id: "first", positions: [large] },
    { account_id: "second", positions: [small] },
  ];
  const summary = summarizeHoldings(portfolios, instruments, (row) => rows.push(row));
  assert.deepEqual(rows.map((row) => row.accountId), ["first", "second"]);
  assert.equal(summary.unrealized, "0.025");
  assert.equal(fmtCredit(summary.unrealized, 2), "0.03");
  assert.equal(summary.pricesReady, true);
  instruments.delete(small.symbol);
  assert.equal(summarizeHoldings(portfolios, instruments, () => {}).pricesReady, false);
});

test("period changes retain small credits and handle negative or zero starting values", () => {
  assert.equal(valuationChange("10000000000000000", "9999999999999999.99").amount, "-0.01");
  assert.deepEqual(valuationChange("0", "0.01"), { amount: "0.01", pct: null });
  assert.deepEqual(valuationChange("-1", "1"), { amount: "2", pct: null });
});
