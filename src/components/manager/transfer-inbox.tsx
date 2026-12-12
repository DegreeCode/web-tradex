"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useSessionAccess } from "@/components/session-access";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError } from "@/lib/api";
import { useManagerRequests, useRespondManagerRequest } from "@/lib/hooks/symbols";
import type { Instrument } from "@/lib/types";

export function ManagerTransferInbox({
  instrument,
  userId,
}: {
  instrument: Pick<Instrument, "symbol" | "name" | "description" | "tags">;
  userId: string;
}) {
  const [open, setOpen] = useState(false);
  const managerAccess = useSessionAccess("FULL");
  if (!managerAccess.allowed) return null;
  // Rarely relevant, so it stays a single line until the user checks it.
  return (
    <div className="px-1 text-[12px] text-app-gray-500">
      <div className="flex items-center justify-between gap-3">
        <span>발행사 매니저 권한 요청을 받았나요?</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={open}
          className="min-h-9 shrink-0 rounded-lg px-1 font-semibold text-app-blue disabled:text-app-gray-400"
        >
          요청 확인
        </button>
      </div>
      {open ? <ManagerTransferInboxResults instrument={instrument} userId={userId} /> : null}
    </div>
  );
}

function ManagerTransferInboxResults({ instrument, userId }: { instrument: Pick<Instrument, "symbol" | "name" | "description" | "tags">; userId: string }) {
  const requests = useManagerRequests(instrument.symbol);
  const respond = useRespondManagerRequest(instrument.symbol);
  const rows = (requests.data?.data ?? []).filter(
    (request) => request.target_user_id === userId && request.status === "PENDING",
  );

  if (requests.isLoading) return <p className="mt-3 text-[12px] text-app-gray-400">확인 중…</p>;
  if (requests.isError) {
    return (
      <p className="mt-3 text-[12px] text-app-gray-400">
        {isApiError(requests.error, "ACL_FORBIDDEN") ? "도착한 요청이 없어요" : errorMessage(requests.error)}
      </p>
    );
  }
  if (rows.length === 0) return <p className="mt-3 text-[12px] text-app-gray-400">도착한 요청이 없어요</p>;

  return (
    <div className="mt-3 space-y-2">
      {rows.map((request) => (
        <div key={request.request_id} className="rounded-xl bg-card p-3">
          <p className="text-[12px] text-app-gray-600">{request.reason}</p>
          <div className="mt-2 flex gap-2">
            {(["ACCEPT", "REJECT"] as const).map((decision) => (
              <Button
                key={decision}
                type="button"
                size="sm"
                variant={decision === "ACCEPT" ? "default" : "outline"}
                disabled={respond.isPending}
                onClick={() =>
                  respond.mutate(
                    { requestId: request.request_id, decision },
                    {
                      onSuccess: () => toast.success(decision === "ACCEPT" ? "요청을 수락했어요" : "요청을 거절했어요"),
                      onError: (error) => toast.error(errorMessage(error)),
                    },
                  )
                }
                className="h-8 flex-1 rounded-lg text-[12px] font-bold"
              >
                {decision === "ACCEPT" ? "수락" : "거절"}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
