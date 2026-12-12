import { addDecimal, multiplyDecimal, toNumber } from "./format";
import { isQuotedPrice } from "./instruments";
import type { Instrument, Portfolio, Position } from "./types";

export interface HoldingView {
  position: Position;
  instrument: Instrument | undefined;
  /** Missing or initial placeholder prices do not imply a total loss. */
  valueCredit: string | null;
  /** Numeric score for ranking. Display and aggregate the exact Credit string. */
  value: number | null;
  changePct: number | null;
}

export type AccountHolding = HoldingView & { accountId: string };

/** Subtract first so small changes survive even on large balances. */
export function valuationChange(from: string, to: string) {
  const amount = addDecimal(to, multiplyDecimal(from, "-1", 16));
  const basis = toNumber(from);
  return { amount, pct: basis > 0 ? (Number(amount) / basis) * 100 : null };
}

export function buildHolding(
  position: Position,
  instrumentMap: ReadonlyMap<string, Instrument>,
): HoldingView {
  const instrument = instrumentMap.get(position.symbol);
  const price = instrument?.curve_spot_price;
  const valueCredit = isQuotedPrice(price) && /^\d+(?:\.\d{1,8})?$/.test(position.total_quantity)
    ? multiplyDecimal(price, position.total_quantity, 16) : null;
  const value = valueCredit === null ? null : Number(valueCredit);
  const changePct = valueCredit === null ? null : valuationChange(position.cost_basis, valueCredit).pct;
  return { position, instrument, valueCredit, value, changePct };
}

/** Both pages value every row. The home page only retains its top three. */
export function summarizeHoldings(
  portfolios: Pick<Portfolio, "account_id" | "positions">[],
  instrumentMap: ReadonlyMap<string, Instrument>,
  onHolding: (row: AccountHolding) => void,
) {
  let stockValue = "0";
  let costBasis = "0";
  let pricesReady = true;
  for (const portfolio of portfolios) {
    for (const position of portfolio.positions) {
      const holding = buildHolding(position, instrumentMap);
      if (holding.valueCredit === null) pricesReady = false;
      else stockValue = addDecimal(stockValue, holding.valueCredit);
      costBasis = addDecimal(costBasis, position.cost_basis);
      onHolding({ ...holding, accountId: portfolio.account_id });
    }
  }
  const { amount, pct } = valuationChange(costBasis, stockValue);
  return { unrealized: amount, unrealizedPct: pct, pricesReady };
}
