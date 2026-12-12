import { formatMinutes, permissionSummary } from "@/lib/device-link";
import type { LinkedPermission } from "@/lib/types";

export function approvalSummary({
  bindNetwork,
  ttl,
  idle,
  permissions,
  accountIds,
  labels,
}: {
  bindNetwork: boolean;
  ttl: number;
  idle: number | null;
  permissions: LinkedPermission[];
  accountIds: string[];
  labels: ReadonlyMap<string, string>;
}): string {
  const target =
    accountIds.length === 1
      ? (labels.get(accountIds[0]) ?? "추가 계좌")
      : `계좌 ${accountIds.length}개`;
  const where = bindNetwork ? "요청한 접속 위치에서 " : "";
  const what =
    permissions.length <= 1 ? `${target}를 조회만 할 수 있어요.` : `${target}에서 ${permissionSummary(permissions)}을 할 수 있어요.`;
  const idlePart = idle === null ? "" : ` 그 사이 ${formatMinutes(idle)} 동안 쓰지 않으면 먼저 끊겨요.`;
  return `승인하면 이 기기는 ${where}${formatMinutes(ttl)} 동안 ${what}${idlePart}`;
}
