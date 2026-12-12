"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { Surface } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { formatMinutes, permissionSummary, type DeviceLinkScopeRequest } from "@/lib/device-link";
import { fmtDateTime } from "@/lib/format";

export type Outcome = { kind: "approved"; scope: DeviceLinkScopeRequest; approvedAt: number } | { kind: "denied" };

export function OutcomeView({ outcome, onAgain }: { outcome: Outcome; onAgain: () => void }) {
  if (outcome.kind === "denied") {
    return (
      <Surface className="text-center">
        <p className="text-[17px] font-bold text-app-gray-900">요청을 거부했어요</p>
        <p className="mt-1 text-[13px] text-app-gray-500">요청한 기기는 로그인되지 않아요.</p>
        <Button type="button" variant="outline" onClick={onAgain} className="mt-5 h-11 w-full rounded-xl">
          다른 코드 입력
        </Button>
      </Surface>
    );
  }
  const { scope } = outcome;
  // The session starts when the other browser picks it up, a few seconds later.
  const expiresAt = new Date(outcome.approvedAt + scope.ttl_minutes * 60_000).toISOString();
  return (
    <div className="space-y-3">
      <Surface className="text-center">
        <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-app-blue-light">
          <Check aria-hidden="true" className="size-7 text-app-blue" strokeWidth={2.5} />
        </div>
        <p className="text-[19px] font-bold text-app-gray-900">승인했어요</p>
        <p className="mt-1 text-[13px] text-app-gray-500">요청한 기기가 곧 자동으로 로그인돼요.</p>
        <dl className="mt-5 grid grid-cols-[5.5rem_1fr] gap-y-2 border-t border-app-gray-100 pt-4 text-left text-[14px]">
          <dt className="text-app-gray-500">이름</dt>
          <dd className="font-medium text-app-gray-900">{scope.name}</dd>
          <dt className="text-app-gray-500">권한</dt>
          <dd className="font-medium text-app-gray-900">{permissionSummary(scope.permissions)}</dd>
          <dt className="text-app-gray-500">계좌</dt>
          <dd className="font-medium text-app-gray-900">{scope.account_ids.length}개</dd>
          <dt className="text-app-gray-500">접속 위치</dt>
          <dd className="font-medium text-app-gray-900">{scope.bind_to_requester_network ? "요청한 위치로 제한" : "제한 없음"}</dd>
          <dt className="text-app-gray-500">끊기는 때</dt>
          <dd className="numeric font-medium break-keep text-app-gray-900">
            {fmtDateTime(expiresAt)}, 또는 {formatMinutes(scope.idle_timeout_minutes)} 미사용 시
          </dd>
        </dl>
      </Surface>
      <p className="text-center text-[13px] text-app-gray-500">
        연결된 기기는 보안 메뉴의 세션 목록에서 언제든 끊을 수 있어요.
      </p>
      <Link
        href="/security"
        prefetch={false}
        className="flex h-12 items-center justify-center rounded-xl bg-card text-[15px] font-bold text-app-gray-800 shadow-raised"
      >
        보안 메뉴로 가기
      </Link>
    </div>
  );
}
