"use client";

import { useLayoutEffect, useRef, useState, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useSessionAccess } from "@/components/session-access";
import { apiData, buildQuery, onLinkedNetworkChanged, onSessionExpired, postIdempotentData } from "@/lib/api";
import { noteSelfAction } from "@/lib/live-notifications";
import {
  estimateMarginReturnPercent,
  invalidateMarginQueries,
  marginErrorMessage,
  type MarginPosition,
  type MarginPositionsData,
  type MarginSide,
} from "@/lib/margin";
import {
  canRetryMarginClosure,
  classifyMarginClosureReturn,
  executeMarginClosures,
  marginClosureSummary,
  prepareMarginClosures,
  reconcileMarginClosures,
  type MarginClosureAttempt,
} from "@/lib/margin-close-all";

export type ProfitLossFilter = "ALL" | "PROFIT" | "LOSS";

export type AccountProps = {
  accountId: string;
  accountName: string;
  authenticated: boolean;
};

export type FlowProps = AccountProps & {
  initialResults: MarginClosureAttempt[] | null;
  onResultsChange: (results: MarginClosureAttempt[] | null) => void;
};

export function useMarginCloseAllFlow({ accountId, accountName, authenticated, initialResults, onResultsChange }: FlowProps) {
  const queryClient = useQueryClient();
  const access = useSessionAccess("MARGIN");
  const [open, setOpen] = useState(initialResults !== null);
  const [preparing, setPreparing] = useState(false);
  const [running, setRunning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [targets, setTargets] = useState<MarginClosureAttempt[]>([]);
  const [results, setResults] = useState<MarginClosureAttempt[] | null>(initialResults);
  const [side, setSide] = useState<MarginSide | "ALL">("ALL");
  const [symbols, setSymbols] = useState<string[] | null>(null);
  const [profitLoss, setProfitLoss] = useState<ProfitLossFilter>("ALL");
  const busy = useRef(false);
  const generation = useRef(0);

  useLayoutEffect(() => {
    generation.current++;
    const invalidate = () => { generation.current++; };
    const offExpired = onSessionExpired(invalidate);
    const offNetwork = onLinkedNetworkChanged(invalidate);
    return () => {
      invalidate();
      offExpired();
      offNetwork();
    };
  }, []);

  const allowed = Boolean(accountId) && authenticated && access.allowed;
  const working = running || checking;
  const unresolved = results?.some((attempt) => attempt.state === "unknown") ?? false;
  const retryable = results?.some(canRetryMarginClosure) ?? false;
  const retryUnavailable = results?.some((attempt) => attempt.state === "unknown" && !canRetryMarginClosure(attempt)) ?? false;
  const selectedSymbols = useMemo(() => symbols === null ? null : new Set(symbols), [symbols]);
  const selection = useMemo(() => targets.filter(({ position }) =>
    (side === "ALL" || position.side === side) &&
    (selectedSymbols === null || selectedSymbols.has(position.symbol)) &&
    (profitLoss === "ALL" || classifyMarginClosureReturn(estimateMarginReturnPercent(position)) === profitLoss)
  ), [targets, side, selectedSymbols, profitLoss]);
  const symbolOptions = useMemo(() => [...new Set(targets.map(({ position }) => position.symbol))].sort(), [targets]);
  const everything = side === "ALL" && symbols === null && profitLoss === "ALL";

  async function prepare() {
    if (!allowed || busy.current || unresolved) return;
    busy.current = true;
    setPreparing(true);
    const token = generation.current;
    const isCurrent = () => generation.current === token;
    try {
      const collected = await prepareMarginClosures(
        (accountId, cursor) => apiData<MarginPositionsData>(
          `/api/v1/margin/positions${buildQuery({ limit: 50, cursor, account_id: accountId })}`,
        ),
        accountId,
        isCurrent,
      );
      if (!isCurrent()) return;
      setTargets(collected);
      setResults(null);
      onResultsChange(null);
      setSide("ALL");
      setSymbols(null);
      setProfitLoss("ALL");
      setOpen(true);
    } catch (error) {
      if (isCurrent()) toast.error(marginErrorMessage(error));
    } finally {
      if (isCurrent()) {
        busy.current = false;
        setPreparing(false);
      }
    }
  }

  async function checkUnknown() {
    if (!allowed || busy.current || !results || !unresolved) return;
    busy.current = true;
    setChecking(true);
    const token = generation.current;
    const isCurrent = () => generation.current === token;
    try {
      const checked = await reconcileMarginClosures(
        (position) => apiData<MarginPosition>(`/api/v1/margin/positions/${position.position_id}`),
        results,
        isCurrent,
        (progress) => {
          setResults(progress);
          rememberResults(progress);
          invalidateMarginQueries(queryClient);
        },
      );
      if (!isCurrent()) return;
      const description = marginClosureSummary(checked);
      if (checked.some((attempt) => attempt.state === "unknown")) {
        toast.warning("일부 포지션의 현재 상태를 확인하지 못했어요", { description });
      } else {
        toast.success("포지션의 현재 상태를 확인했어요", { description });
      }
    } catch (error) {
      if (isCurrent()) toast.error(marginErrorMessage(error));
    } finally {
      if (isCurrent()) {
        busy.current = false;
        setChecking(false);
      }
    }
  }

  async function execute(attempts: MarginClosureAttempt[]) {
    if (!allowed || busy.current || !attempts.some((attempt) => attempt.state === "pending")) return;
    busy.current = true;
    setRunning(true);
    setResults(attempts);
    const token = generation.current;
    const isCurrent = () => generation.current === token;
    let latest = attempts;
    let stopError: unknown;
    try {
      latest = await executeMarginClosures(
        (position) => {
          // Keep a conservative snapshot before sending. Switching accounts must
          // not discard an uncertain request and unlock a fresh close-all later.
          rememberResults(latest, position.position_id);
          noteSelfAction("TRADE_EXECUTED", position.symbol);
          // The shared API client owns retry keys; {} uses server-default slippage.
          return postIdempotentData<MarginPosition>(`/api/v1/margin/positions/${position.position_id}/closure`, {});
        },
        attempts,
        isCurrent,
        (progress) => {
          latest = progress;
          setResults(progress);
          rememberResults(progress);
          invalidateMarginQueries(queryClient);
        },
      );
    } catch (error) {
      if (!isCurrent()) return;
      stopError = error;
    } finally {
      if (isCurrent()) {
        busy.current = false;
        setRunning(false);
      }
    }
    if (!isCurrent()) return;
    const description = `${marginClosureSummary(latest)}${stopError ? ` · ${marginErrorMessage(stopError)}` : ""}`;
    if (latest.every((attempt) => attempt.state === "closed")) {
      toast.success("선택한 포지션을 모두 정산했어요", { description });
    } else {
      toast.warning("전량 청산 결과를 확인해주세요", { description });
    }
  }

  function rememberResults(attempts: MarginClosureAttempt[], inFlightId?: string) {
    onResultsChange(attempts.map((attempt) => {
      const inFlight = attempt.position.position_id === inFlightId;
      if (inFlight) {
        return {
          ...attempt,
          state: "unknown" as const,
          error: new Error("계좌를 전환해 요청 결과를 확인하지 못했어요"),
        };
      }
      if (attempt.state !== "pending") return attempt;
      return {
        ...attempt,
        state: "skipped",
        error: new Error("요청을 실행하기 전에 작업이 중단됐어요"),
      };
    }));
  }

  function changeOpen(next: boolean) {
    if (busy.current) return;
    setOpen(next);
    if (!next && !unresolved) {
      setResults(null);
      onResultsChange(null);
    }
  }

  function retryUnknown() {
    if (!results) return;
    void execute(results.map((attempt) => canRetryMarginClosure(attempt)
      ? { ...attempt, state: "pending", error: undefined, reconciliationError: undefined }
      : attempt));
  }

  return {
    accountName, allowed, preparing, working, unresolved, open, prepare, setOpen, changeOpen,
    results, checking, running, targets, access, retryUnavailable, retryable, retryUnknown,
    checkUnknown, side, setSide, symbols, setSymbols, profitLoss, setProfitLoss, symbolOptions,
    selectedSymbols, selection, everything, execute,
  };
}

export type CloseAllFlow = ReturnType<typeof useMarginCloseAllFlow>;
