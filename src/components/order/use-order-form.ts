"use client";

import { orderResult } from "./order-dialog-loaders";
import { useId, useMemo, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { toast } from "sonner";
import { useExchangeInfo } from "@/lib/exchange-info";
import { exitPriceError, orderExpiry, trailingDistance, triggerLimitPriceError } from "@/lib/advanced-order";
import { useOrderRetry } from "@/lib/advanced-order-hooks";
import { errorMessage } from "@/lib/api";
import { noteSelfAction } from "@/lib/live-notifications";
import { shouldShowTradeExecutionPopup } from "@/lib/preferences";
import {
  liveReferencePrice,
  slippageRequestFields,
  slippageSettingsError,
  useSlippageSettings,
} from "@/lib/slippage";
import { compareDecimal, isDecimalInput, isPositiveDecimal, normalizeDecimalInput, scaleDecimal } from "@/lib/format";
import { findPosition } from "@/lib/hooks/accounts";
import { useOrderSimulation, usePlaceOrder } from "@/lib/hooks/orders";
import { useSessionAccess } from "@/components/session-access";
import type {
  Position,
  Account,
  Instrument,
  Order,
  OrderRequest,
  OrderSimulationRequest,
  Portfolio,
} from "@/lib/types";

export type Side = "BUY" | "SELL";
type OrderMode = "MARKET" | "TRIGGER";
type AmountMode = "CREDIT" | "QUANTITY";

/** The symbol screen owns one account/portfolio query for both chart and form. */
export interface OrderAccountState {
  accountId: string;
  accounts: UseQueryResult<Account[]>;
  portfolio: UseQueryResult<Portfolio>;
  onAccountChange: (accountId: string) => void;
}

export interface OrderFormProps {
  instrument: Instrument;
  defaultSide?: Side;
  accountState: OrderAccountState;
}

export type OrderQuote = Pick<Instrument, "symbol" | "state" | "curve_spot_price">;

export function orderAccountInputs({ accounts, portfolio, accountId, onAccountChange }: OrderAccountState, position: Position | undefined) {
  return {
    accountId, onAccountChange, accounts: accounts.data,
    accountsLoading: accounts.isLoading, portfolioPending: portfolio.isPending,
    portfolioReady: Boolean(portfolio.data),
    balanceError: accounts.isError ? accounts.error : portfolio.isError ? portfolio.error : null,
    retryBalance: accounts.isError ? accounts.refetch : portfolio.refetch,
    availableCredit: portfolio.data?.available_credit ?? "0",
    availableQuantity: position?.available_quantity ?? "0",
  };
}

export type OrderInputs = ReturnType<typeof orderAccountInputs> & OrderQuote & { defaultSide?: Side };

export function projectOrderInputs({ instrument, accountState, defaultSide }: OrderFormProps): OrderInputs {
  return {
    symbol: instrument.symbol, state: instrument.state, curve_spot_price: instrument.curve_spot_price, defaultSide,
    ...orderAccountInputs(accountState, findPosition(accountState.portfolio.data, instrument.symbol)),
  };
}

export function useOrderForm({ symbol, state, curve_spot_price: spot, defaultSide = "BUY", ...account }: OrderInputs) {
  const { data: exchangeInfo } = useExchangeInfo();
  const { accountId: resolvedAccountId, onAccountChange, availableCredit, availableQuantity, balanceError, retryBalance } = account;
  const accountList = account.accounts ?? [];
  const [side, setSide] = useState<Side>(defaultSide);
  const [orderMode, setOrderMode] = useState<OrderMode>("MARKET");
  const [amountMode, setAmountMode] = useState<AmountMode>("QUANTITY");
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("");
  // A selected ratio button keeps the input tied to the live balance until the
  // user edits it or changes side, account, or amount mode.
  const [linkedPercent, setLinkedPercent] = useState<number | null>(null);
  const [condition, setCondition] = useState<"GTE" | "LTE">("LTE");
  const [targetPrice, setTargetPrice] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [trailing, setTrailing] = useState(false);
  const [trailingPercent, setTrailingPercent] = useState("");
  const [triggerPolicy, setTriggerPolicy] = useState<import("@/lib/types").TriggerPolicy>({});
  const [bracket, setBracket] = useState(false);
  const [takeProfit, setTakeProfit] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [exitOpen, setExitOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { settings: slippageSettings, setMode: setSlippageMode, setSlippage, setLimitPrice } = useSlippageSettings();
  const [result, setResult] = useState<Order | null>(null);
  const fieldId = useId();

  const placeOrder = usePlaceOrder();
  // Simulation shares the order route, so a session without TRADE can't quote either.
  const tradeAccess = useSessionAccess("TRADE");

  const effectiveAmountMode: AmountMode = side === "SELL" ? "QUANTITY" : amountMode;
  const balanceReady = Boolean(resolvedAccountId && account.portfolioReady);

  const { orderAmount, orderQuantity } = useMemo(() => {
    if (linkedPercent === null) return { orderAmount: amount, orderQuantity: quantity };
    return side === "BUY"
      ? { orderAmount: scaleDecimal(availableCredit, linkedPercent / 100, 16), orderQuantity: quantity }
      : { orderAmount: amount, orderQuantity: scaleDecimal(availableQuantity, linkedPercent / 100, 8) };
  }, [linkedPercent, side, amount, quantity, availableCredit, availableQuantity]);

  const trading = state === "TRADING";
  const retry = useOrderRetry<OrderRequest>({
    symbol: symbol, accountId: resolvedAccountId, side, orderMode,
    amountMode, amount, quantity, linkedPercent, condition, targetPrice, expiresAt,
    trailing, trailingPercent, triggerPolicy, bracket, takeProfit, stopLoss, slippageSettings,
  });

  const inputError = useMemo(() => {
    if (!trading) return "현재 거래할 수 없는 종목이에요";
    if (effectiveAmountMode === "CREDIT") {
      if (!isDecimalInput(orderAmount, 16) || !isPositiveDecimal(orderAmount)) {
        return "주문할 금액을 입력해주세요";
      }
    } else {
      if (!isDecimalInput(orderQuantity, 8) || !isPositiveDecimal(orderQuantity)) {
        return "주문할 수량을 입력해주세요";
      }
    }
    if (orderMode === "TRIGGER") {
      if (trailing && trailingDistance(trailingPercent) === null) return "추적 거리는 0.0001~99.9999%로 입력해주세요";
      if (trailing && slippageSettings.mode === "PRICE_LIMIT") return "추적 주문은 슬리피지 비율로 설정해주세요";
      if (!trailing && (!isDecimalInput(targetPrice, 8) || !isPositiveDecimal(targetPrice))) {
        return "목표 가격을 입력해주세요";
      }
      if (bracket && side === "BUY") {
        const error = exitPriceError(takeProfit.trim(), stopLoss.trim());
        if (error) return error;
      }
    }
    const slippageValidation = slippageSettingsError(slippageSettings, side, exchangeInfo?.trade);
    if (slippageValidation) return slippageValidation;
    if (
      orderMode === "TRIGGER" &&
      !trailing &&
      slippageSettings.mode === "PRICE_LIMIT"
    ) {
      return triggerLimitPriceError(side, condition, targetPrice, slippageSettings.limitPrice.trim());
    }
    return null;
  }, [
    trading,
    exchangeInfo?.trade,
    effectiveAmountMode,
    orderAmount,
    orderQuantity,
    orderMode,
    targetPrice,
    condition,
    slippageSettings,
    side,
    trailing, trailingPercent, bracket, takeProfit, stopLoss,
  ]);

  const accountFeedback = balanceError
    ? "주문 계좌 정보를 확인하지 못했어요"
    : account.accountsLoading || (resolvedAccountId && account.portfolioPending)
      ? "주문 계좌 정보를 불러오는 중이에요"
      : !resolvedAccountId ? "주문할 계좌가 없어요" : null;
  const validationError = accountFeedback ?? inputError ?? (
    orderMode === "MARKET" && effectiveAmountMode === "CREDIT" && compareDecimal(orderAmount, availableCredit) > 0
      ? "Credit 잔액이 부족해요"
      : side === "SELL" && compareDecimal(orderQuantity, availableQuantity) > 0
        ? "보유 수량이 부족해요"
        : null
  );
  const simulationPayload = useMemo<OrderSimulationRequest | null>(() => {
    if (!tradeAccess.allowed || orderMode !== "MARKET" || inputError || !balanceReady) return null;
    return {
      symbol: symbol,
      side,
      order_type: "MARKET",
      ...(resolvedAccountId ? { account_id: resolvedAccountId } : {}),
      ...(effectiveAmountMode === "CREDIT"
        ? { credit_amount: normalizeDecimalInput(orderAmount, 16) }
        : { quantity: normalizeDecimalInput(orderQuantity, 8) }),
      ...slippageRequestFields(slippageSettings),
    };
  }, [tradeAccess.allowed, orderMode, inputError, balanceReady, symbol, side, resolvedAccountId, effectiveAmountMode, orderAmount, orderQuantity, slippageSettings]);
  // Trigger orders leave the reference to the server, which uses the target price.
  const referencePrice = orderMode === "MARKET" ? liveReferencePrice(slippageSettings, spot) : undefined;
  const simulation = useOrderSimulation(simulationPayload, referencePrice);
  const quote = simulation.data;

  function submit() {
    if (placeOrder.isPending || !tradeAccess.allowed) return;
    let payload: OrderRequest;
    try {
      payload = retry.prepare(() => {
        if (validationError) throw new Error(validationError);
        const payload: OrderRequest = {
          symbol: symbol,
          side,
          order_type: orderMode,
          ...slippageRequestFields(slippageSettings),
        };
        if (resolvedAccountId) payload.account_id = resolvedAccountId;
        if (orderMode === "TRIGGER") {
          Object.assign(payload, triggerPolicy);
          payload.trigger_condition = trailing ? side === "SELL" ? "LTE" : "GTE" : condition;
          if (trailing) payload.trailing_ppm = trailingDistance(trailingPercent)!;
          else payload.trigger_price = normalizeDecimalInput(targetPrice, 8);
          if (bracket && side === "BUY") payload.bracket = {
            take_profit_price: normalizeDecimalInput(takeProfit, 8),
            stop_loss_price: normalizeDecimalInput(stopLoss, 8),
            ...triggerPolicy,
            ...(payload.slippage_ppm !== undefined ? { slippage_ppm: payload.slippage_ppm } : {}),
          };
          if (expiresAt) payload.expires_at = orderExpiry(expiresAt);
        }
        if (effectiveAmountMode === "CREDIT") payload.credit_amount = normalizeDecimalInput(orderAmount, 16);
        else payload.quantity = normalizeDecimalInput(orderQuantity, 8);
        if (referencePrice) payload.slippage_reference_price = referencePrice;
        return payload;
      });
    } catch (error) {
      toast.error(errorMessage(error));
      return;
    }

    // The fill notification can beat the response. With the result dialog on it
    // would repeat the dialog; with it off the toast is the only confirmation.
    if (orderMode === "MARKET" && shouldShowTradeExecutionPopup()) {
      noteSelfAction("TRADE_EXECUTED", symbol);
    }
    orderResult.preload();
    placeOrder.mutate(payload, {
      onSuccess: (order) => {
        retry.success(payload);
        if (order.status === "PENDING" || shouldShowTradeExecutionPopup()) {
          setResult(order);
        }
        setAmount("");
        setQuantity("");
        setLinkedPercent(null);
        setTargetPrice("");
        setExpiresAt("");
      },
      onError: (error) => {
        retry.failure(payload, error);
        toast.error(errorMessage(error));
      },
    });
  }

  function applyPercent(percent: number) {
    // Tapping the selected ratio again releases it and clears what it filled in.
    if (linkedPercent === percent) {
      setLinkedPercent(null);
      if (side === "BUY") setAmount("");
      else setQuantity("");
      return;
    }
    if (side === "BUY") setAmountMode("CREDIT");
    setLinkedPercent(percent);
  }

  const inputValue = effectiveAmountMode === "CREDIT" ? orderAmount : orderQuantity;
  // An empty form already reads as "enter an amount"; only surface problems
  // once there is something to correct.
  const feedback = retry.hasPayload && placeOrder.isError
    ? "이전 주문 결과를 확인하지 못했어요. 같은 내용으로 다시 시도할 수 있어요."
    : !inputValue.trim() && !accountFeedback && trading ? null : validationError;

  return {
    symbol, exchangeInfo, retryBalance, resolvedAccountId, onAccountChange, accountList,
    side, setSide, orderMode, setOrderMode, amountMode, setAmountMode, setAmount, setQuantity,
    linkedPercent, setLinkedPercent, condition, setCondition, targetPrice, setTargetPrice,
    expiresAt, setExpiresAt, trailing, setTrailing, trailingPercent, setTrailingPercent,
    triggerPolicy, setTriggerPolicy, bracket, setBracket, takeProfit, setTakeProfit, stopLoss,
    setStopLoss, exitOpen, setExitOpen, advancedOpen, setAdvancedOpen, slippageSettings,
    setSlippageMode, setSlippage, setLimitPrice, result, setResult, fieldId, placeOrder,
    tradeAccess, effectiveAmountMode, availableCredit, availableQuantity, balanceReady,
    balanceError, spot, trading, retry, validationError, simulationPayload, simulation, quote,
    submit, applyPercent, inputValue, feedback,
  };
}

export type OrderFormModel = ReturnType<typeof useOrderForm>;
