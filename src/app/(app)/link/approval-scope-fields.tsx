"use client";

import { ErrorBlock, SkeletonRows, Surface } from "@/components/primitives";
import { Segmented } from "@/components/segmented";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/api";
import {
  PERMISSION_LABELS,
  PERMISSION_ORDER,
  formatMinutes,
  permissionLocked,
  togglePermission,
} from "@/lib/device-link";
import type { Account, LinkedPermission } from "@/lib/types";
import type { ApprovalScope } from "./approval-form";
import { Field, CheckRow } from "./approval-controls";
import { approvalSummary } from "./approval-summary";

const PERMISSION_HINTS: Record<LinkedPermission, string> = {
  READ: "잔고, 주문 내역, 시세를 볼 수 있어요",
  TRADE: "매수·매도 주문을 내고 취소할 수 있어요",
  TRANSFER: "다른 계좌나 사용자에게 Credit을 보낼 수 있어요",
  MARGIN: "마진 포지션을 열고 닫을 수 있어요. 주문 권한이 함께 켜져요",
};

export function ApprovalScopeFields({ form }: { form: ApprovalScope }) {
  const {
    name, setName, permissions, setPermissions, accountList, labels, accounts, selectedSet,
    selectedAccounts, toggleAccount, bindNetwork, setBindNetwork, ttl, setTtl, ttlOptions, idle,
    idleOptions, setIdlePreference,
  } = form;
  return (
    <>
      <Surface>
        <h2 className="text-[15px] font-bold text-app-gray-900">이 기기에 줄 권한</h2>

        <Field label="이름">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            aria-label="연결 이름"
            className="h-11 rounded-xl"
          />
        </Field>

        <Field label="할 수 있는 일">
          <div className="space-y-1.5">
            {PERMISSION_ORDER.map((permission) => (
              <CheckRow
                key={permission}
                checked={permissions.includes(permission)}
                locked={permissionLocked(permission, permissions)}
                onToggle={() => setPermissions((current) => togglePermission(current, permission))}
                title={PERMISSION_LABELS[permission]}
                tag={permission === "READ" ? "항상 포함" : undefined}
                description={PERMISSION_HINTS[permission]}
              />
            ))}
          </div>
        </Field>

        <Field label="계좌">
          {accounts.isLoading ? (
            <SkeletonRows rows={1} />
          ) : accounts.isError ? (
            <ErrorBlock message={errorMessage(accounts.error)} onRetry={() => void accounts.refetch()} />
          ) : (
            <div className="space-y-1.5">
              {accountList.map((account: Account) => (
                <CheckRow
                  key={account.account_id}
                  checked={selectedSet.has(account.account_id)}
                  onToggle={() => toggleAccount(account.account_id)}
                  title={labels.get(account.account_id)!}
                  description={account.account_id}
                  numericDescription
                />
              ))}
            </div>
          )}
        </Field>

        <Field label="접속 위치 제한">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-app-gray-50 px-3.5 py-3">
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-app-gray-900">요청한 접속 위치에서만 허용</span>
              <span className="block text-[12px] text-app-gray-500">네트워크가 바뀌면 자동으로 끊겨요.</span>
            </span>
            <Switch checked={bindNetwork} onCheckedChange={setBindNetwork} aria-label="요청한 접속 위치에서만 허용" />
          </label>
        </Field>

        <Field label="최대 사용 시간" hint="쓰고 있어도 이 시간이 지나면 끊겨요">
          <Segmented
            value={String(ttl)}
            onChange={(value) => setTtl(Number(value))}
            options={ttlOptions.map((minutes) => ({ value: String(minutes), label: formatMinutes(minutes) }))}
          />
        </Field>

        <Field label="쓰지 않으면 끊기" hint="이 시간 동안 요청이 없으면 끊겨요">
          {idleOptions.length > 0 && idle !== null ? (
            <Segmented
              value={String(idle)}
              onChange={(value) => setIdlePreference(Number(value))}
              options={idleOptions.map((minutes) => ({ value: String(minutes), label: formatMinutes(minutes) }))}
            />
          ) : (
            <p className="text-[13px] text-app-gray-500">최대 사용 시간을 더 길게 골라주세요</p>
          )}
        </Field>
      </Surface>

      <p className="rounded-xl bg-app-blue-light px-3.5 py-3 text-[13px] leading-relaxed break-keep text-app-gray-800">
        {approvalSummary({ bindNetwork, ttl, idle, permissions, accountIds: selectedAccounts, labels })}
      </p>
    </>
  );
}
