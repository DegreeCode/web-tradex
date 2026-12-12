"use client";

import { useState } from "react";
import { toast } from "sonner";
import { UserNameLookup } from "@/components/user-name-lookup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/api";
import { useCreateManagerRequest, useManagerRequests, useRespondManagerRequest } from "@/lib/hooks/symbols";
import type { Instrument } from "@/lib/types";
import { MANAGER_REQUEST_STATUS } from "./status";

export function TransferSection({ instrument, userId }: { instrument: Pick<Instrument, "symbol">; userId: string }) {
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const createRequest = useCreateManagerRequest(instrument.symbol);
  const respond = useRespondManagerRequest(instrument.symbol);
  const requests = useManagerRequests(instrument.symbol);
  const rows = requests.data?.data ?? [];

  function submit() {
    if (createRequest.isPending) return;
    if (!target.trim()) {
      toast.error("이전받을 사용자 ID를 입력해주세요");
      return;
    }
    if (!reason.trim()) {
      toast.error("매니저 이전 사유를 입력해주세요");
      return;
    }
    createRequest.mutate(
      { target_user_id: target.trim(), reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success("매니저 이전 요청을 보냈어요");
          setTarget("");
          setReason("");
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-relaxed text-app-gray-500">
        종목 발행사 권한을 다른 사용자에게 넘길 수 있어요. 상대방이 수락하면 권한이 이전됩니다.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="manager-target">이전받을 사용자 ID</Label>
        <Input
          id="manager-target"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          placeholder="usr_..."
          className="numeric h-11 rounded-xl"
        />
      </div>
      <div className="space-y-1.5">
        <UserNameLookup userId={target} />
        <Label htmlFor="manager-reason">사유</Label>
        <Input
          id="manager-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className="h-11 rounded-xl"
        />
      </div>
      <Button
        type="button"
        onClick={submit}
        disabled={createRequest.isPending}
        className="h-11 w-full rounded-xl bg-app-blue text-[14px] font-bold text-white hover:bg-app-blue-hover pressable"
      >
        {createRequest.isPending ? "요청 중…" : "이전 요청 보내기"}
      </Button>

      {rows.length > 0 ? (
        <div className="space-y-2 pt-2">
          <p className="text-[13px] font-semibold text-app-gray-500">요청 내역</p>
          {rows.map((request) => (
            <div key={request.request_id} className="rounded-xl bg-card p-3">
              <div className="flex items-center justify-between">
                <span className="numeric text-[12px] text-app-gray-600">
                  {request.target_user_id}
                </span>
                <span className="text-[11px] font-semibold text-app-gray-500">
                  {Object.hasOwn(MANAGER_REQUEST_STATUS, request.status)
                    ? MANAGER_REQUEST_STATUS[request.status]
                    : request.status}
                </span>
              </div>
              {request.status === "PENDING" && request.target_user_id === userId ? (
                <div className="mt-2 flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={respond.isPending}
                    onClick={() =>
                      respond.mutate(
                        { requestId: request.request_id, decision: "ACCEPT" },
                        {
                          onSuccess: () => toast.success("이전 요청을 수락했어요"),
                          onError: (error) => toast.error(errorMessage(error)),
                        },
                      )
                    }
                    className="h-8 flex-1 rounded-lg bg-app-blue text-[12px] font-bold"
                  >
                    수락
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={respond.isPending}
                    onClick={() =>
                      respond.mutate(
                        { requestId: request.request_id, decision: "REJECT" },
                        {
                          onSuccess: () => toast.success("이전 요청을 거절했어요"),
                          onError: (error) => toast.error(errorMessage(error)),
                        },
                      )
                    }
                    className="h-8 flex-1 rounded-lg text-[12px] font-bold"
                  >
                    거절
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
