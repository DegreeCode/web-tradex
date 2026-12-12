import {
  fmtCompact,
  fmtCompactQuantity,
  fmtCredit,
  fmtDateTime,
  fmtPercentFromPPM,
  fmtPrice,
  fmtQuantity,
  shortId,
} from "@/lib/format";
import type { Disclosure } from "@/lib/types";
import { ownValue, STATE_LABEL, SIDE_LABEL, DIRECTION_LABEL } from "./catalog";

interface DisclosureDetail {
  label: string;
  value: string;
  /** Unit-compacted value for the one-line list summary. */
  short?: string;
}

function payloadText(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return null;
}

function payloadNumber(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key];
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(number) ? number : null;
}

function addDisclosureDetail(
  details: DisclosureDetail[],
  label: string,
  value: string | null,
  short?: string,
): void {
  if (value && value !== "-") details.push({ label, value, short });
}

function participantsLabel(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const roles = new Set<string>();
  for (const participant of value) {
    if (!participant || typeof participant !== "object") continue;
    const item = participant as Record<string, unknown>;
    const role = typeof item.role === "string" ? item.role : null;
    const transferRole = typeof item.transfer_role === "string" ? item.transfer_role : null;
    if (role === "CURRENT_OWNER") roles.add("현재 소유자");
    if (role === "PREVIOUS_OWNER") roles.add("이전 소유자");
    if (transferRole === "SEND") roles.add("송신");
    if (transferRole === "RECEIVE") roles.add("수신");
    if (transferRole === "BOTH") roles.add("송수신");
  }
  const roleText = roles.size > 0 ? ` · ${Array.from(roles).join("·")}` : "";
  return `${value.length}명${roleText}`;
}

export function disclosureDetails(disclosure: Disclosure): DisclosureDetail[] {
  const { payload } = disclosure;
  const details: DisclosureDetail[] = [];
  const addText = (label: string, key: string) => addDisclosureDetail(details, label, payloadText(payload, key));
  const addPrice = (label: string, key: string) => {
    const value = payloadText(payload, key);
    addDisclosureDetail(details, label, value ? `${fmtPrice(value)} Credit` : null);
  };
  const addQuantity = (label: string, key: string) => {
    const value = payloadText(payload, key);
    addDisclosureDetail(details, label, value ? `${fmtQuantity(value)}주` : null, value ? `${fmtCompactQuantity(value)}주` : undefined);
  };
  const addCredit = (label: string, key: string) => {
    const value = payloadText(payload, key);
    addDisclosureDetail(details, label, value ? `${fmtCredit(value)} Credit` : null, value ? `${fmtCompact(value)} Credit` : undefined);
  };
  const addDate = (label: string, key: string) => addDisclosureDetail(details, label, fmtDateTime(payloadText(payload, key)));
  const addPpm = (label: string, key: string) => {
    const value = payloadNumber(payload, key);
    addDisclosureDetail(details, label, value === null ? null : fmtPercentFromPPM(value));
  };

  switch (disclosure.type) {
    case "ADDITIONAL_ISSUANCE":
    case "ISSUANCE_CREATED":
      addCredit("예치 금액", "deposit_credit");
      addPrice("발행 전 가격", "price_before");
      addPrice("발행 후 가격", "price_after");
      addPpm("가격 희석률", "price_dilution_ppm");
      addQuantity("잠금 발행량", "locked_shares_issued");
      addQuantity("풀 발행량", "pool_shares_issued");
      addQuantity("총 발행량", "total_shares_issued");
      addQuantity("발행 후 총 공급량", "total_supply_after");
      addPpm("24시간 공급 증가율", "rolling_24h_supply_increase_ppm");
      addDisclosureDetail(details, "강제 발행", payloadText(payload, "forced") === "true" ? "예" : null);
      addDate("발행 시각", "issued_at");
      break;
    case "LOCKUP_RELEASE":
      addQuantity("해제 물량", "released_quantity");
      addQuantity("해제 후 락업 물량", "locked_supply_after");
      addQuantity("해제 후 유통 물량", "circulating_supply_after");
      addDate("해제 시각", "released_at");
      break;
    case "MANAGER_CHANGED":
    case "MANAGER_FORCED_CHANGE":
      addDisclosureDetail(details, "이전 매니저", shortId(payloadText(payload, "previous_manager_user_id")));
      addDisclosureDetail(details, "새 매니저", shortId(payloadText(payload, "manager_user_id")));
      addText("변경 사유", "reason");
      break;
    case "SYMBOL_HALTED":
    case "SYMBOL_RESUMED":
      addDisclosureDetail(details, "상태", ownValue(STATE_LABEL, payloadText(payload, "state") ?? "") ?? "상태 변경");
      addText("사유", "reason");
      addDate("예정 시각", "halted_until");
      break;
    case "DELIST_SCHEDULED":
      addDate("예정 시각", "scheduled_at");
      addText("사유", "reason");
      break;
    case "DELIST_CANCELED":
      addText("사유", "reason");
      break;
    case "DELISTED":
      addQuantity("정산 대상 물량", "eligible_unlocked_shares");
      addCredit("정산 풀", "pool_credit");
      addPrice("주당 분배금", "distribution_per_share");
      addDate("완료 시각", "delisted_at");
      break;
    case "SYMBOL_METADATA_CHANGED":
      addText("새 이름", "name");
      addText("새 설명", "description");
      break;
    case "GLOBAL_MARKET_HALTED":
    case "GLOBAL_MARKET_RESUMED":
      addDisclosureDetail(details, "상태", ownValue(STATE_LABEL, payloadText(payload, "state") ?? "") ?? "시장 상태 변경");
      addText("사유", "reason");
      addDate("변경 시각", "changed_at");
      addDate("예정 시각", "halted_until");
      break;
    case "OWNER_TRADE":
      addDisclosureDetail(details, "거래", ownValue(SIDE_LABEL, payloadText(payload, "side") ?? "") ?? "거래");
      addQuantity("수량", "quantity");
      addPrice("가격", "price");
      addCredit("거래 금액", "credit");
      addCredit("수수료", "fee");
      addDisclosureDetail(details, "공개 참여자", participantsLabel(payload.owner_participants));
      addDate("체결 시각", "completed_at");
      break;
    case "OWNER_STOCK_TRANSFER":
      addDisclosureDetail(details, "이동", ownValue(DIRECTION_LABEL, payloadText(payload, "direction") ?? "") ?? "주식 이동");
      addQuantity("수량", "quantity");
      addCredit("이동 금액", "credit");
      addCredit("수수료", "fee");
      addDisclosureDetail(details, "본인 계정 간 이동", payloadText(payload, "self_transfer") === "true" ? "예" : null);
      addDisclosureDetail(details, "공개 참여자", participantsLabel(payload.owner_participants));
      addDate("완료 시각", "completed_at");
      break;
    default:
      break;
  }
  return details;
}

export function disclosureSummary(disclosure: Disclosure): string | null {
  return disclosureDetails(disclosure)
    .slice(0, 2)
    .map(({ label, value, short }) => `${label} ${short ?? value}`)
    .join(" · ") || null;
}

/** A symbol's public disclosures, newest first, each openable for its details. */
