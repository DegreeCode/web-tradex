"use client";

import { Suspense, useState } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { ScopeNotice } from "@/components/session-access";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MarginClosureAttempt } from "@/lib/margin-close-all";
import { outlineStyle } from "./margin-close-all-position";
import { useMarginCloseAllFlow, type AccountProps, type FlowProps } from "./use-margin-close-all-flow";
import { preloadable } from "../preloadable";

const resultsBody = preloadable(() => import("./margin-close-all-results").then(module => module.MarginCloseAllResults));
const selectionBody = preloadable(() => import("./margin-close-all-selection").then(module => module.MarginCloseAllSelection));

function preloadBodies() {
  selectionBody.preload();
  resultsBody.preload();
}

export function MarginCloseAllDialog({ accountId, accountName }: { accountId: string; accountName: string }) {
  const { status, user, linkedScope } = useAuth();
  // Never carry a confirmation or results into another authenticated session.
  const identity = JSON.stringify([status, user?.user_id, user?.session_type, linkedScope]);
  return (
    <MarginCloseAllAccounts
      key={identity}
      accountId={accountId}
      accountName={accountName}
      authenticated={status === "authenticated"}
    />
  );
}

function MarginCloseAllAccounts(props: AccountProps) {
  const [snapshots, setSnapshots] = useState<Record<string, MarginClosureAttempt[] | null>>({});
  return (
    <MarginCloseAllFlow
      key={props.accountId}
      {...props}
      initialResults={snapshots[props.accountId] ?? null}
      onResultsChange={(results) => setSnapshots((previous) => ({ ...previous, [props.accountId]: results }))}
    />
  );
}

function MarginCloseAllFlow(props: FlowProps) {
  const form = useMarginCloseAllFlow(props);
  const {
    accountName, allowed, preparing, working, unresolved, open, prepare, setOpen, changeOpen,
    results, checking, running, targets, access, selection, everything, execute,
  } = form;
  return (
    <>
      <button
        type="button"
        disabled={!allowed || preparing || working || unresolved}
        onPointerEnter={preloadBodies}
        onFocus={preloadBodies}
        onClick={() => {
          preloadBodies();
          void prepare();
        }}
        title={unresolved ? "결과 미확인 요청을 먼저 확인해주세요" : undefined}
        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-app-red/30 px-3 text-[13px] font-semibold text-app-red hover:bg-app-red-light disabled:opacity-50 pressable"
      >
        {preparing ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
        {preparing ? "청산 대상 확인 중…" : "전량 청산"}
      </button>
      {unresolved && !open ? <button type="button" onClick={() => setOpen(true)} className={outlineStyle}>청산 결과</button> : null}

      <Dialog open={open} onOpenChange={changeOpen}>
        <Suspense fallback={null}>
          <DialogContent showCloseButton={!working} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {results
                  ? (checking ? "현재 상태 확인 중" : running ? "전량 청산 처리 중" : "전량 청산 결과")
                  : targets.length ? "청산할 포지션을 선택해주세요" : "청산할 포지션이 없어요"}
              </DialogTitle>
              <DialogDescription>
                현재 선택한 계좌({accountName})의 보유 포지션에만 적용해요. 시스템이 정산 중인 포지션은 제외해요.
              </DialogDescription>
            </DialogHeader>

            {!access.allowed ? <ScopeNotice reason={access.reason} /> : null}

            {results ? (
              <resultsBody.Component form={form} results={results} />
            ) : targets.length > 0 ? (
              <selectionBody.Component form={form} />
            ) : <p className="text-[13px] text-app-gray-500">이 계좌에는 직접 청산할 수 있는 보유 포지션이 없어요.</p>}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" disabled={working} onClick={() => changeOpen(false)} className={outlineStyle}>
                {results || targets.length === 0 ? "닫기" : "취소"}
              </button>
              {!results && targets.length > 0 ? (
                <button
                  type="button"
                  disabled={!allowed || selection.length === 0}
                  onClick={() => void execute(selection)}
                  className="min-h-10 rounded-xl bg-app-red px-4 py-2.5 text-[14px] font-bold text-white hover:opacity-90 disabled:bg-app-gray-200 disabled:text-app-gray-400 pressable"
                >
                  {everything ? "전량 청산 실행" : "선택 포지션 청산 실행"}
                </button>
              ) : null}
            </div>
          </DialogContent>
        </Suspense>
      </Dialog>
    </>
  );
}
