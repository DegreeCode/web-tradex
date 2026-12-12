"use client";

import { useMemo, useState, useRef, useCallback } from "react";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, errorMessage, postData, postIdempotentData } from "@/lib/api";
import {
  DEVICE_LINK_APPROVE_OPTIONS_PATH,
  DEVICE_LINK_APPROVE_PATH,
  DEVICE_LINK_DENY_PATH,
  idleChoices,
  pickChoice,
  remainingSeconds,
  scopeLimits,
  ttlChoices,
  type DeviceLinkLookup,
  type DeviceLinkScopeRequest,
} from "@/lib/device-link";
import { useAccounts } from "@/lib/hooks/accounts";
import { noteSelfAction } from "@/lib/live-notifications";
import type { Account, LinkedPermission } from "@/lib/types";
import { getPasskeyAssertion, webauthnErrorMessage, type CeremonyEnvelope } from "@/lib/webauthn";
import type { Outcome } from "./approval-outcome";
import { Countdown } from "./countdown";
import { ApprovalScopeFields } from "./approval-scope-fields";
import { useAccountLabels } from "@/components/account-labels";

const EMPTY_ACCOUNTS: Account[] = [];

function useApprovalScope(lookup: DeviceLinkLookup) {
  const accounts = useAccounts();
  const limits = useMemo(() => scopeLimits(lookup), [lookup]);
  const ttlOptions = useMemo(() => ttlChoices(limits), [limits]);

  const [name, setName] = useState(lookup.device_summary);
  const [permissions, setPermissions] = useState<LinkedPermission[]>(["READ"]);
  const [accountIds, setAccountIds] = useState<string[] | null>(null);
  const [bindNetwork, setBindNetwork] = useState(true);
  const [ttl, setTtl] = useState(() => pickChoice(ttlOptions, limits.default_ttl_minutes) ?? limits.max_ttl_minutes);
  const [idlePreference, setIdlePreference] = useState(limits.default_idle_minutes);
  const idleOptions = idleChoices(limits, ttl);
  const idle = pickChoice(idleOptions, idlePreference);
  const accountList = accounts.data ?? EMPTY_ACCOUNTS;
  // Until the person changes it, the selection is the primary account.
  const selectedAccounts = useMemo(
    () => accountIds ?? accountList.filter((account) => account.is_primary).map((account) => account.account_id),
    [accountIds, accountList],
  );
  const selectedSet = useMemo(() => new Set(selectedAccounts), [selectedAccounts]);
  const labels = useAccountLabels(accountList);

  function toggleAccount(id: string) {
    setAccountIds(
      selectedSet.has(id) ? selectedAccounts.filter((value) => value !== id) : [...selectedAccounts, id],
    );
  }
  return {
    name, setName, permissions, setPermissions, accountList, labels, accounts, selectedSet,
    selectedAccounts, toggleAccount, bindNetwork, setBindNetwork, ttl, setTtl, ttlOptions, idle,
    idleOptions, setIdlePreference,
  };
}

export type ApprovalScope = ReturnType<typeof useApprovalScope>;

export function ApprovalForm({
  code,
  lookup,
  onDone,
  onExpired,
}: {
  code: string;
  lookup: DeviceLinkLookup;
  onDone: (outcome: Outcome) => void;
  onExpired: () => void;
}) {
  const form = useApprovalScope(lookup);
  const { name, permissions, selectedAccounts, bindNetwork, ttl, idle } = form;
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [initialTime] = useState(() => Date.now());
  const lastTick = useRef(initialTime);
  const [expired, setExpired] = useState(() => remainingSeconds(lookup.expires_at, initialTime) === 0);
  const onTick = useCallback((now: number, ended: boolean) => {
    lastTick.current = now;
    if (ended) setExpired(true);
  }, []);
  function expiredNow() {
    if (remainingSeconds(lookup.expires_at, Date.now()) > 0) return false;
    setExpired(true);
    return true;
  }

  const trimmedName = name.trim();
  const problem =
    trimmedName.length === 0
      ? "이름을 입력해주세요"
      : selectedAccounts.length === 0
        ? "계좌를 하나 이상 골라주세요"
        : idle === null
          ? "사용 시간이 너무 짧아요"
          : null;

  async function approve() {
    if (busy !== null || expiredNow()) return;
    if (problem || idle === null) {
      if (problem) toast.error(problem);
      return;
    }
    const approvedAt = lastTick.current;
    const scope: DeviceLinkScopeRequest = {
      name: trimmedName,
      permissions,
      account_ids: selectedAccounts,
      bind_to_requester_network: bindNetwork,
      ttl_minutes: ttl,
      idle_timeout_minutes: idle,
    };
    setBusy("approve");
    noteSelfAction("AUTH_DEVICE_LINK_APPROVED");
    try {
      const options = await postData<CeremonyEnvelope<PublicKeyCredentialRequestOptionsJSON>>(
        DEVICE_LINK_APPROVE_OPTIONS_PATH,
        { user_code: code },
      );
      const assertion = await getPasskeyAssertion(options);
      await postIdempotentData(DEVICE_LINK_APPROVE_PATH, {
        user_code: code,
        ceremony_id: assertion.ceremonyId,
        credential: assertion.credential,
        scope,
      });
      onDone({ kind: "approved", scope, approvedAt });
    } catch (error) {
      toast.error(error instanceof ApiError ? errorMessage(error) : webauthnErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function deny() {
    if (busy !== null || expiredNow()) return;
    setBusy("deny");
    try {
      await postData(DEVICE_LINK_DENY_PATH, { user_code: code });
      onDone({ kind: "denied" });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Countdown lookup={lookup} initialTime={initialTime} onTick={onTick} />
      <ApprovalScopeFields form={form} />

      {expired ? (
        <div className="space-y-2">
          <p className="text-center text-[13px] text-app-gray-500">코드가 만료됐어요. 요청한 기기에서 새 코드를 받아주세요.</p>
          <Button type="button" variant="outline" onClick={onExpired} className="h-12 w-full rounded-xl text-[15px]">
            새 코드 입력
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void deny()}
            disabled={busy !== null}
            className="h-12 rounded-xl text-[15px] font-bold"
          >
            {busy === "deny" ? "거부 중…" : "거부"}
          </Button>
          <Button
            type="button"
            onClick={() => void approve()}
            disabled={busy !== null || problem !== null}
            className="h-12 rounded-xl bg-app-blue text-[15px] font-bold text-white hover:bg-app-blue-hover pressable"
          >
            {busy === "approve" ? "확인 중…" : "패스키로 승인"}
          </Button>
        </div>
      )}
    </>
  );
}
