"use client";

import { Suspense } from "react";
import { BackLink, LoadingBlock, PageHeader } from "@/components/primitives";
import { LinkApproval } from "./link-lookup";

export default function LinkPage() {
  return (
    <div className="mx-auto max-w-[560px] space-y-4">
      <PageHeader
        title="기기 연결 승인"
        subtitle="패스키를 쓸 수 없는 기기를 이 기기의 승인으로 로그인시켜요"
        back={<BackLink href="/security" label="보안으로" />}
      />
      <Suspense fallback={<LoadingBlock />}>
        <LinkApproval />
      </Suspense>
    </div>
  );
}
