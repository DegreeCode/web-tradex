"use client";

import { fmtDateTime, fmtRelative, shortId } from "@/lib/format";
import { formatMinutes, permissionSummary } from "@/lib/device-link";
import type { SessionInfo, SessionScope } from "@/lib/types";

export function linkedScopeOf(session: SessionInfo): SessionScope | null {
  return typeof session.scope === "object" && session.scope !== null ? session.scope : null;
}

export function SessionRow({
  session,
  canRevoke,
  pending,
  onRevoke,
}: {
  session: SessionInfo;
  canRevoke: boolean;
  pending: boolean;
  onRevoke: () => void;
}) {
  const scope = linkedScopeOf(session);
  const title = session.is_current ? "현재 기기" : scope ? scope.name : shortId(session.session_id);
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-app-gray-50 px-3 py-2.5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="min-w-0 truncate text-[13px] font-semibold text-app-gray-900">{title}</p>
          {session.scope === "RECOVERY" ? (
            <span className="rounded-md bg-app-orange-light px-1.5 py-0.5 text-[10px] font-semibold text-app-orange">
              복구 모드
            </span>
          ) : null}
          {scope ? (
            <span className="rounded-md bg-app-blue-light px-1.5 py-0.5 text-[10px] font-semibold text-app-blue">
              연결된 기기
            </span>
          ) : null}
        </div>
        {scope ? (
          <p className="text-[11px] break-keep text-app-gray-500">
            {permissionSummary(scope.permissions)} · 계좌 {scope.account_ids.length}개
            {scope.network_bound ? " · 접속 위치 제한" : ""} · {formatMinutes(scope.idle_timeout_minutes)} 미사용 시 끊김
          </p>
        ) : null}
        <p className="text-[11px] text-app-gray-500">
          최근 활동 {fmtRelative(session.last_seen_at)} · 만료 {fmtDateTime(session.expires_at)}
        </p>
      </div>
      {canRevoke ? (
        <button
          type="button"
          onClick={onRevoke}
          disabled={pending}
          className="min-h-9 shrink-0 rounded-lg bg-card px-2.5 text-[12px] font-semibold text-app-gray-700 hover:bg-app-gray-100 disabled:opacity-50"
        >
          {session.is_current ? "이 기기 로그아웃" : scope ? "끊기" : "로그아웃"}
        </button>
      ) : null}
    </div>
  );
}
