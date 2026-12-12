"use client";

import { useState } from "react";
import { Surface } from "@/components/primitives";
import { Segmented } from "@/components/segmented";
import { ScopeNotice, useSessionAccess } from "@/components/session-access";
import type { Instrument } from "@/lib/types";
import { IssuanceSection } from "./issuance-section";
import { MetadataSection } from "./metadata-section";
import { TransferSection } from "./transfer-section";

export function ManagerPanel({ instrument, userId }: { instrument: Pick<Instrument, "symbol" | "name" | "description" | "tags">; userId: string }) {
  const [tab, setTab] = useState<"ISSUANCE" | "METADATA" | "TRANSFER">("ISSUANCE");
  // Issuer tools sit on the listing routes, which a linked session never reaches.
  const managerAccess = useSessionAccess("FULL");

  return (
    <Surface>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[17px] font-bold tracking-[-0.02em] text-app-gray-900">발행사 관리</h2>
        <span className="rounded-md bg-app-blue-light px-1.5 py-0.5 text-[11px] font-semibold text-app-blue-dark">
          MANAGER
        </span>
      </div>
      {managerAccess.allowed ? (
        <ManagerTabs tab={tab} setTab={setTab} instrument={instrument} userId={userId} />
      ) : (
        <ScopeNotice reason={`발행사 관리는 ${managerAccess.reason}`} />
      )}
    </Surface>
  );
}

function ManagerTabs({
  tab,
  setTab,
  instrument,
  userId,
}: {
  tab: "ISSUANCE" | "METADATA" | "TRANSFER";
  setTab: (tab: "ISSUANCE" | "METADATA" | "TRANSFER") => void;
  instrument: Pick<Instrument, "symbol" | "name" | "description" | "tags">;
  userId: string;
}) {
  return (
    <>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: "ISSUANCE", label: "추가 발행" },
          { value: "METADATA", label: "정보 수정" },
          { value: "TRANSFER", label: "매니저 이전" },
        ]}
        className="mb-4"
      />
      {tab === "ISSUANCE" ? <IssuanceSection instrument={instrument} /> : null}
      {tab === "METADATA" ? <MetadataSection instrument={instrument} /> : null}
      {tab === "TRANSFER" ? <TransferSection instrument={instrument} userId={userId} /> : null}
    </>
  );
}
