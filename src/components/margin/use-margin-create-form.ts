"use client";

import { useOrderRetry } from "@/lib/advanced-order-hooks";
import { useAuth } from "@/components/auth-provider";
import { managerMarginSideBlocked, useExchangeInfo } from "@/lib/exchange-info";
import {
  liveReferencePrice,
  slippageRequestFields,
  slippageSettingsError,
  useSlippageSettings,
} from "@/lib/slippage";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useSessionAccess } from "@/components/session-access";
import { useMarginCapacity } from "@/lib/hooks/margin-capacity";
import { addDecimal, fmtDateTime, multiplyDecimal } from "@/lib/format";
import { defaultAccountId as pickDefaultAccount } from "@/lib/accounts";
import { useAccounts } from "@/lib/hooks/accounts";
import { useInstrument, useMarketState } from "@/lib/hooks/market";
import { noteSelfAction } from "@/lib/live-notifications";
import {
  buildMarginCreateRequest,
  getLeverageBounds,
  isIndefiniteMarginBlock,
  marginErrorMessage,
  marginPartialFillText,
  marginSideEligible,
  useCreateMarginPosition,
  validateCollateralAmount,
  validateLeverage,
  type MarginCreateRequest,
  type MarginEligibility,
  type MarginSide,
} from "@/lib/margin";
import type { useMarginSymbolOptions } from "./margin-symbol-options";

export interface MarginCreateProps {
  eligibility?: MarginEligibility;
  eligibilityPending?: boolean;
  active?: boolean;
  initialSymbol?: string;
  selectedAccountId?: string;
  onCreated?: () => void;
}

type SymbolList = ReturnType<typeof useMarginSymbolOptions>;

export function useMarginCreateForm({ eligibility, eligibilityPending = false, active = true, initialSymbol, selectedAccountId, onCreated }: MarginCreateProps, { optionList, optionsPending, optionsFailed, retryOptions }: SymbolList) {
  const { data: exchangeInfo } = useExchangeInfo();
  const accountsQuery = useAccounts();
  const accounts = accountsQuery.data ?? [];
  const marketStateQuery = useMarketState();
  const marketState = marketStateQuery.data;

  // Account resolution
  const currentAccountId = selectedAccountId || pickDefaultAccount(accounts);
  const currentAccount = accounts.find((a) => a.account_id === currentAccountId);

  // Form states
  const [symbol, setSymbol] = useState(initialSymbol ?? "");
  const resolvedSymbol = symbol || initialSymbol || optionList[0]?.symbol || "";
  const { capacity } = useMarginCapacity(resolvedSymbol, active);
  const [side, setSide] = useState<MarginSide>("LONG");
  const [sideInitialized, setSideInitialized] = useState(false);
  const [collateral, setCollateral] = useState("");
  const [leverage, setLeverage] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const { settings: slippageSettings, setMode: setSlippageMode, setSlippage, setLimitPrice } = useSlippageSettings();

  const longEligible = marginSideEligible(eligibility, "LONG");
  const shortEligible = marginSideEligible(eligibility, "SHORT");
  const isEligibleToOpen = side === "LONG" ? longEligible : shortEligible;
  const otherSideEligible = side === "LONG" ? shortEligible : longEligible;
  const sideLabel = side === "LONG" ? "롱" : "숏";
  const otherSideLabel = side === "LONG" ? "숏" : "롱";

  // Resolve the initial side once; later eligibility updates preserve user choices.
  if (eligibility && !sideInitialized) {
    setSideInitialized(true);
    if (!isEligibleToOpen && otherSideEligible) {
      setSide(side === "LONG" ? "SHORT" : "LONG");
      setLimitPrice("");
    }
  }

  const selectedInstrument = useInstrument(active ? resolvedSymbol : undefined).data;
  // A Long opens by buying, a Short by selling.
  const tradeSide: "BUY" | "SELL" = side === "LONG" ? "BUY" : "SELL";
  const createMutation = useCreateMarginPosition();
  const retry = useOrderRetry<MarginCreateRequest>({
    accountId: currentAccountId, symbol: resolvedSymbol, side, collateral, leverage, slippageSettings,
  });

  // Active leverage cap from eligibility
  const maxLeverageStr = useMemo(() => {
    if (!eligibility) return "1.0";
    return side === "LONG" ? eligibility.max_long_leverage : eligibility.max_short_leverage;
  }, [eligibility, side]);

  const leverageBounds = useMemo(() => {
    return getLeverageBounds(side, maxLeverageStr);
  }, [side, maxLeverageStr]);

  // Keep the user's choice while it is within the current side's eligibility.
  const resolvedLeverage = useMemo(() => {
    if (!leverageBounds) return "";
    if (leverage && !validateLeverage(leverage, side, maxLeverageStr)) return leverage;
    return (leverageBounds.min / 10).toFixed(1);
  }, [leverage, leverageBounds, side, maxLeverageStr]);

  // Validations
  const collateralError = validateCollateralAmount(collateral, currentAccount?.available_credit);
  const leverageError = validateLeverage(resolvedLeverage, side, maxLeverageStr);

  const isGlobalHalted = marketState?.state === "GLOBAL_HALTED";
  const isSymbolTrading = Boolean(selectedInstrument && selectedInstrument.state === "TRADING");
  const { user } = useAuth();
  // Simulation shares the margin route, so a session without MARGIN can't quote either.
  const marginAccess = useSessionAccess("MARGIN");
  const managerSideBlocked = Boolean(
    user &&
    selectedInstrument?.manager_user_id === user.user_id &&
    managerMarginSideBlocked(side, exchangeInfo?.margin.manager_own_symbol_block),
  );

  const payload =
    active && marginAccess.allowed &&
    !collateralError &&
    !leverageError &&
    currentAccount &&
    !accountsQuery.isError &&
    !isGlobalHalted &&
    isSymbolTrading &&
    isEligibleToOpen &&
    !managerSideBlocked &&
    resolvedSymbol &&
    !slippageSettingsError(slippageSettings, tradeSide, exchangeInfo?.trade)
      ? buildMarginCreateRequest({
          account_id: currentAccountId,
          symbol: resolvedSymbol,
          side,
          collateral,
          leverage: resolvedLeverage,
          ...slippageRequestFields(slippageSettings),
        })
      : null;
  const referencePrice = liveReferencePrice(slippageSettings, selectedInstrument?.curve_spot_price);

  const canSubmit = active && marginAccess.allowed && !createMutation.isPending && (retry.hasPayload || Boolean(payload));

  // Estimation
  const estimatedNotional = useMemo(() => {
    if (!collateral || !resolvedLeverage) return null;
    return multiplyDecimal(collateral, resolvedLeverage, 4);
  }, [collateral, resolvedLeverage]);

  const estimatedBorrow = useMemo(() => {
    if (!collateral || !resolvedLeverage) return null;
    if (side === "LONG") {
      // LONG borrows the part of the position above the collateral itself.
      return multiplyDecimal(collateral, addDecimal(resolvedLeverage, "-1"), 4);
    }
    // SHORT: Borrowing shares equivalent to collateral * leverage
    return multiplyDecimal(collateral, resolvedLeverage, 4);
  }, [collateral, resolvedLeverage, side]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const invalidSlippage = slippageSettingsError(slippageSettings, tradeSide, exchangeInfo?.trade);
    if (!retry.hasPayload && invalidSlippage) { toast.error(invalidSlippage); return; }
    if (!canSubmit) return;

    noteSelfAction("TRADE_EXECUTED", resolvedSymbol);
    let request: MarginCreateRequest | undefined;
    try {
      request = retry.prepare(() => {
        if (!payload) throw new Error("입력 내용을 확인해주세요");
        return referencePrice ? { ...payload, slippage_reference_price: referencePrice } : payload;
      });
      const position = await createMutation.mutateAsync(request);
      retry.success(request);
      const label = `${resolvedSymbol} ${side === "LONG" ? "롱" : "숏"} 포지션`;
      // The server clips entry to the executable collateral; the rest stays in the account.
      if (position.execution?.partially_filled) {
        toast.warning(`${label}을 일부만 열었어요`, {
          description: `${marginPartialFillText(position.execution)}. 사용하지 않은 담보는 차감되지 않아요.`,
        });
      } else {
        toast.success(`${label}을 열었어요`);
      }
      setCollateral("");
      onCreated?.();
    } catch (err) {
      if (request) retry.failure(request, err);
      toast.error(marginErrorMessage(err));
    }
  }

  const availableCredit = currentAccount?.available_credit;
  const blockedReason = eligibility && !eligibility.can_open
    ? eligibility.manual_blocked
      ? "관리자가 신규 개설을 막아 둔 계정이에요."
      : eligibility.blocked_until
        ? isIndefiniteMarginBlock(eligibility.blocked_until)
          ? "강제청산이 누적되어 신규 개설이 무기한 제한돼요."
          : `강제청산이 누적되어 ${fmtDateTime(eligibility.blocked_until)}까지 신규 개설이 제한돼요.`
        : "신규 개설 요건(유효 거래일 수 등)을 아직 충족하지 않았어요."
    : eligibility && !isEligibleToOpen
      ? otherSideEligible
        ? `아직 ${sideLabel} 자격이 없어요. ${otherSideLabel} 포지션만 열 수 있어요.`
        : `아직 ${sideLabel} 개설 자격을 충족하지 않았어요.`
    : null;

  return {
    eligibility, eligibilityPending, exchangeInfo, optionList, optionsPending, optionsFailed,
    retryOptions, currentAccountId, resolvedSymbol, capacity, side, setSide, collateral,
    setCollateral, setSymbol, setLeverage, showAdvanced, setShowAdvanced, showPolicy,
    setShowPolicy, slippageSettings, setSlippageMode, setSlippage, setLimitPrice, longEligible,
    shortEligible, isEligibleToOpen, sideLabel, selectedInstrument, tradeSide, createMutation,
    retry, leverageBounds, resolvedLeverage, collateralError, leverageError, isGlobalHalted,
    marginAccess, managerSideBlocked, payload, referencePrice, canSubmit, estimatedNotional,
    estimatedBorrow, handleSubmit, availableCredit, blockedReason,
  };
}

export type MarginCreateModel = ReturnType<typeof useMarginCreateForm>;
