"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Surface } from "@/components/primitives";
import { formatRemaining, remainingSeconds, type DeviceLinkLookup } from "@/lib/device-link";
import { fmtRelative } from "@/lib/format";

export function Countdown({ lookup, initialTime, onTick }: {
  lookup: DeviceLinkLookup;
  initialTime: number;
  onTick: (now: number, expired: boolean) => void;
}) {
  const [now, setNow] = useState(initialTime);
  const remaining = remainingSeconds(lookup.expires_at, now);
  const expired = remaining === 0;

  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      const expired = remainingSeconds(lookup.expires_at, current) === 0;
      onTick(current, expired);
      if (!expired) timer = window.setTimeout(tick, 1000);
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) tick();
    };
    if (!document.hidden) {
      if (remainingSeconds(lookup.expires_at, Date.now()) === 0) tick();
      else timer = window.setTimeout(tick, 1000);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [lookup.expires_at, onTick]);
  return (
    <Surface>
      <h2 className="text-[15px] font-bold text-app-gray-900">요청한 기기</h2>
      <dl className="mt-3 grid grid-cols-[5.5rem_1fr] gap-y-2 text-[14px]">
        <dt className="text-app-gray-500">기기</dt>
        <dd className="font-medium text-app-gray-900">{lookup.device_summary}</dd>
        <dt className="text-app-gray-500">네트워크</dt>
        <dd className="font-medium break-keep text-app-gray-900">
          이 기기와{" "}
          <span className={lookup.same_network ? "text-app-gray-900" : "text-app-blue"}>
            {lookup.same_network ? "같은 네트워크" : "다른 네트워크"}
          </span>
          에서 요청했어요
        </dd>
        <dt className="text-app-gray-500">요청 시각</dt>
        <dd className="numeric font-medium text-app-gray-900">{fmtRelative(lookup.created_at)}</dd>
        <dt className="text-app-gray-500">남은 시간</dt>
        <dd className="numeric font-medium text-app-gray-900">{expired ? "만료됨" : formatRemaining(remaining)}</dd>
      </dl>
      <div className="mt-3 flex gap-2.5 rounded-xl bg-app-orange-light px-3.5 py-3 text-[13px] leading-relaxed break-keep text-app-gray-800">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-app-orange" />
        <p>
          <strong>직접 요청한 게 아니면 거부하세요.</strong> 누군가 코드를 알려주며 승인을 부탁했다면 계정을
          빼앗으려는 시도일 수 있어요.
        </p>
      </div>
    </Surface>
  );
}
