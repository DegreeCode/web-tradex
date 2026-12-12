import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  FilePenLine,
  FileText,
  Landmark,
  LockKeyhole,
  Megaphone,
  OctagonAlert,
  RefreshCw,
  ShieldAlert,
  UserRound,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

type DisclosureTone = "blue" | "green" | "orange" | "red" | "gray";

interface DisclosurePresentation {
  title: string;
  description: string;
  icon: LucideIcon;
  tone: DisclosureTone;
}

export const DISCLOSURE_PRESENTATION: Record<string, DisclosurePresentation> = {
  ADDITIONAL_ISSUANCE: {
    title: "추가 발행",
    description: "새로운 발행 내역이 공시되었어요",
    icon: Landmark,
    tone: "blue",
  },
  ISSUANCE_CREATED: {
    title: "추가 발행",
    description: "새로운 발행 내역이 공시되었어요",
    icon: Landmark,
    tone: "blue",
  },
  LOCKUP_RELEASE: {
    title: "락업 해제",
    description: "잠금 물량이 유통 물량으로 전환되었어요",
    icon: LockKeyhole,
    tone: "green",
  },
  MANAGER_CHANGED: {
    title: "매니저 변경",
    description: "종목 매니저가 변경되었어요",
    icon: UserRound,
    tone: "blue",
  },
  MANAGER_FORCED_CHANGE: {
    title: "매니저 변경",
    description: "운영에 의해 종목 매니저가 변경되었어요",
    icon: ShieldAlert,
    tone: "orange",
  },
  SYMBOL_HALTED: {
    title: "거래 정지",
    description: "종목 거래가 일시 정지되었어요",
    icon: OctagonAlert,
    tone: "red",
  },
  SYMBOL_RESUMED: {
    title: "거래 재개",
    description: "종목 거래가 다시 시작되었어요",
    icon: RefreshCw,
    tone: "green",
  },
  DELIST_SCHEDULED: {
    title: "상장폐지 예정",
    description: "상장폐지 일정이 공시되었어요",
    icon: CalendarClock,
    tone: "orange",
  },
  DELIST_CANCELED: {
    title: "상장폐지 취소",
    description: "예정된 상장폐지가 취소되었어요",
    icon: RefreshCw,
    tone: "green",
  },
  DELISTED: {
    title: "상장폐지 완료",
    description: "종목의 상장폐지가 완료되었어요",
    icon: OctagonAlert,
    tone: "red",
  },
  SYMBOL_METADATA_CHANGED: {
    title: "종목 정보 변경",
    description: "종목 이름이나 설명이 변경되었어요",
    icon: FilePenLine,
    tone: "blue",
  },
  GLOBAL_MARKET_HALTED: {
    title: "시장 거래 정지",
    description: "전체 시장 거래가 일시 정지되었어요",
    icon: Megaphone,
    tone: "red",
  },
  GLOBAL_MARKET_RESUMED: {
    title: "시장 거래 재개",
    description: "전체 시장 거래가 다시 시작되었어요",
    icon: Activity,
    tone: "green",
  },
  OWNER_TRADE: {
    title: "소유자 거래 공시",
    description: "소유자 관련 거래 내역이 공개되었어요",
    icon: ArrowUpRight,
    tone: "orange",
  },
  OWNER_STOCK_TRANSFER: {
    title: "소유자 주식 이동",
    description: "소유자 관련 주식 이동 내역이 공개되었어요",
    icon: WalletCards,
    tone: "orange",
  },
};

export const FALLBACK_DISCLOSURE: DisclosurePresentation = {
  title: "시장 공시",
  description: "새로운 시장 소식이 등록되었어요",
  icon: FileText,
  tone: "gray",
};

export function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export const DISCLOSURE_TONE_CLASS: Record<DisclosureTone, { icon: string; badge: string }> = {
  blue: { icon: "bg-app-blue-light text-app-blue", badge: "bg-app-blue-light text-app-blue-dark" },
  green: { icon: "bg-app-green-light text-app-green", badge: "bg-app-green-light text-app-green" },
  orange: { icon: "bg-app-orange-light text-app-orange", badge: "bg-app-orange-light text-app-orange" },
  red: { icon: "bg-app-red-light text-app-red", badge: "bg-app-red-light text-app-red" },
  gray: { icon: "bg-app-gray-100 text-app-gray-500", badge: "bg-app-gray-100 text-app-gray-600" },
};

export const STATE_LABEL: Record<string, string> = {
  HALTED: "거래 정지",
  TRADING: "거래 중",
  RESUMED: "거래 재개",
};

export const SIDE_LABEL: Record<string, string> = { BUY: "매수", SELL: "매도" };
export const DIRECTION_LABEL: Record<string, string> = {
  SEND: "보냄",
  RECEIVE: "받음",
  BOTH: "보냄·받음",
  SELF_TRANSFER: "본인 계정 간 이동",
};
