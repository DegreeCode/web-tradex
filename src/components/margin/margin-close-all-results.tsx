"use client";

import { Loader2 } from "lucide-react";
import { fmtCredit, fmtQuantity } from "@/lib/format";
import { marginErrorMessage, marginPartialFillText } from "@/lib/margin";
import { marginClosureSummary, type MarginClosureAttempt } from "@/lib/margin-close-all";
import { PositionHeading, outlineStyle } from "./margin-close-all-position";
import type { CloseAllFlow } from "./use-margin-close-all-flow";

export function MarginCloseAllResults({ form, results }: { form: CloseAllFlow; results: MarginClosureAttempt[] }) {
  const {
    allowed, working, unresolved, checking, running, retryUnavailable, retryable,
    retryUnknown, checkUnknown,
  } = form;
  return (
    <div className="min-w-0 space-y-3">
      <p role="status" className="numeric break-words text-[13px] font-semibold text-app-gray-900">
        {checking ? "현재 상태 확인 중 · " : running ? "전량 청산 처리 중 · " : "전량 청산 결과 · "}{marginClosureSummary(results)}
      </p>
      <ul aria-label="포지션별 청산 결과" className="max-h-64 space-y-2 overflow-y-auto">
        {results.map((attempt) => (
          <li key={attempt.position.position_id} className="min-w-0 rounded-xl bg-app-gray-50 p-3">
            <PositionHeading position={attempt.position} />
            <p className="mt-1 break-words text-[12px] text-app-gray-600">
              {resultLabel(attempt)}
              {attempt.result?.execution ? ` · ${marginPartialFillText(attempt.result.execution)}` : ""}
              {attempt.error ? ` · ${marginErrorMessage(attempt.error)}` : ""}
              {attempt.reconciliationError ? ` · 현재 상태 확인 실패: ${marginErrorMessage(attempt.reconciliationError)}` : ""}
              {attempt.result?.status === "CLOSED" ? ` · 정산금 ${fmtCredit(attempt.result.settled_payout, 4)} Credit` : ""}
            </p>
          </li>
        ))}
      </ul>
      {results.some((attempt) => attempt.state === "open") ? (
        <p className="text-[12px] leading-relaxed text-app-gray-600">
          현재 보유 상태를 확인했어요. 앞서 진행 중이던 청산 요청이 잠시 후 체결될 수 있어요. 새 전량 청산을 시작하면 포지션을 다시 조회해요.
        </p>
      ) : null}
      {unresolved ? (
        <div className="space-y-2 rounded-xl bg-app-red-light p-3">
          <p className="text-[12px] leading-relaxed text-app-red">
            응답을 받지 못한 요청은 이미 체결됐을 수 있어요. 결과 미확인 요청을 확인한 뒤 새 전량 청산을 시작할 수 있어요.
          </p>
          {retryUnavailable ? (
            <p className="text-[12px] leading-relaxed text-app-red">
              안전하게 재시도할 수 없는 미확인 요청이 있어요. 현재 상태를 확인해주세요.
            </p>
          ) : null}
          <button
            type="button"
            disabled={!allowed || working || !retryable}
            className={`${outlineStyle} w-full`}
            onClick={retryUnknown}
          >
            결과 미확인 요청 재시도
          </button>
          <button
            type="button"
            disabled={!allowed || working}
            className={`${outlineStyle} flex w-full items-center justify-center gap-1.5`}
            onClick={() => void checkUnknown()}
          >
            {checking ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
            {checking ? "현재 상태 확인 중…" : "현재 상태 확인"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function resultLabel(attempt: MarginClosureAttempt): string {
  const rounds = attempt.rounds && attempt.rounds > 1 ? attempt.rounds : null;
  switch (attempt.state) {
    case "closed": return rounds ? `전체 종료 · ${rounds}회에 나눠 정산` : "전체 종료";
    case "partial": return `일부 종료 · 잔여 ${fmtQuantity(attempt.result?.quantity)}주${rounds ? ` · ${rounds}회 시도` : ""}`;
    case "open": return `보유 중 · 잔여 ${fmtQuantity(attempt.result?.quantity)}주`;
    case "system": return attempt.result?.status === "LIQUIDATING" ? "시스템 정산 중"
      : attempt.result?.status === "CUSTODY" ? "보호보관 · 시스템 정산 대기" : "시스템 정산 완료";
    case "failed": return "실패";
    case "unknown": return "결과 미확인";
    case "skipped": return "미실행 · 작업이 중단됐어요";
    case "pending": return "미실행 · 순서를 기다리고 있어요";
  }
}
