"use client";

import { CalendarClock, OctagonAlert } from "lucide-react";
import { cn } from "cn";
import { InstrumentAvatar } from "@/components/instrument-list";
import { BackLink, InstrumentStateChip, PageHeader, Surface } from "@/components/primitives";
import {
  compareDecimal,
  fmtCompact,
  fmtCompactQuantity,
  fmtCredit,
  fmtDate,
  fmtDateTime,
  fmtPrice,
  fmtQuantity,
  toNumber,
} from "@/lib/format";
import type { Instrument } from "@/lib/types";
import { memo } from "react";

interface StatItem {
  label: string;
  value: string;
  full?: string;
}

type HeaderProps = Pick<Instrument,
  "state" | "halt_reason" | "halted_until" | "name" | "symbol" |
  "icon_url"
>;

/** Banner for any state that limits trading, with its reason and timing. */
function TradingStateBanner({ instrument }: { instrument: HeaderProps }) {
  if (instrument.state === "TRADING") return null;
  const halted = instrument.state === "HALTED";
  const delisted = instrument.state === "DELISTED";
  const title = halted
    ? "거래가 정지된 종목이에요"
    : delisted
      ? "상장폐지된 종목이에요"
      : "상장폐지가 예정된 종목이에요";
  const detail = [
    instrument.halt_reason,
    halted && instrument.halted_until ? `${fmtDateTime(instrument.halted_until)}까지` : null,
    !halted && !delisted ? "보유 수량과 주문을 확인해주세요" : null,
  ].filter(Boolean).join(" · ");
  const Icon = halted || delisted ? OctagonAlert : CalendarClock;
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2.5 rounded-2xl px-4 py-3",
        halted || delisted ? "bg-app-red-light text-app-red" : "bg-app-orange-light text-app-orange",
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="text-[13px] font-bold">{title}</p>
        {detail ? <p className="mt-0.5 text-[12px] opacity-80">{detail}</p> : null}
      </div>
    </div>
  );
}

export const SymbolHeader = memo(function SymbolHeader(instrument: HeaderProps) {
  return (
    <>
      <PageHeader
        title={instrument.name}
        subtitle={instrument.name !== instrument.symbol ? instrument.symbol : undefined}
        back={<BackLink href="/market" label="마켓으로" />}
        action={
          <div className="flex items-center gap-2">
            <InstrumentStateChip state={instrument.state} />
            <InstrumentAvatar symbol={instrument.symbol} iconUrl={instrument.icon_url} />
          </div>
        }
      />

      <TradingStateBanner instrument={instrument} />
    </>
  );
});

type StatsProps = Pick<Instrument,
  "low" | "high" | "curve_spot_price" | "open" | "volume_shares" |
  "volume_credit" | "locked_supply" | "market_value" | "holder_count" | "circulating_supply" |
  "total_supply" | "listed_at" | "description" | "tags"
>;

export const SymbolStats = memo(function SymbolStats(instrument: StatsProps) {
  // Where the current price sits within today's low–high range.
  const dayLow = toNumber(instrument.low);
  const dayHigh = toNumber(instrument.high);
  const dayPosition = dayHigh > dayLow
    ? Math.min(1, Math.max(0, (toNumber(instrument.curve_spot_price) - dayLow) / (dayHigh - dayLow)))
    : 0.5;
  // Large amounts read in 만/억/조 units; `full` keeps the exact figure for the
  // hover title.
  const todayStats: StatItem[] = [
    { label: "시가", value: fmtPrice(instrument.open) },
    {
      label: "거래량",
      value: `${fmtCompactQuantity(instrument.volume_shares)}주`,
      full: `${fmtQuantity(instrument.volume_shares)}주`,
    },
    {
      label: "거래대금",
      value: `${fmtCompact(instrument.volume_credit)} Credit`,
      full: `${fmtCredit(instrument.volume_credit)} Credit`,
    },
  ];
  const lockedSupply = compareDecimal(instrument.locked_supply, "0") > 0;
  const profile: StatItem[] = [
    {
      label: "시가총액",
      value: `${fmtCompact(instrument.market_value)} Credit`,
      full: `${fmtCredit(instrument.market_value)} Credit`,
    },
    { label: "홀더", value: `${instrument.holder_count.toLocaleString("en-US")}명` },
    {
      label: "유통 / 발행",
      value: `${fmtCompactQuantity(instrument.circulating_supply)} / ${fmtCompactQuantity(instrument.total_supply)}주`,
      full: `${fmtQuantity(instrument.circulating_supply)} / ${fmtQuantity(instrument.total_supply)}주`,
    },
    ...(lockedSupply
      ? [{
          label: "락업",
          value: `${fmtCompactQuantity(instrument.locked_supply)}주`,
          full: `${fmtQuantity(instrument.locked_supply)}주`,
        }]
      : []),
    { label: "상장일", value: fmtDate(instrument.listed_at) },
  ];

  return (
    <Surface>
      <h2 className="text-[17px] font-bold tracking-[-0.02em] text-app-gray-900">
        종목 정보
      </h2>
      <div className="mt-3 rounded-xl bg-app-gray-50 p-3">
        <div className="flex items-center justify-between text-[12px] text-app-gray-500">
          <span>오늘 저가 <b className="numeric font-semibold text-app-blue">{fmtPrice(instrument.low)}</b></span>
          <span>고가 <b className="numeric font-semibold text-app-red">{fmtPrice(instrument.high)}</b></span>
        </div>
        <div className="relative mt-2 h-1.5 rounded-full bg-gradient-to-r from-app-blue/30 to-app-red/30" aria-hidden>
          <span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-app-gray-900 shadow"
            style={{ left: `${dayPosition * 100}%` }}
          />
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2">
          {todayStats.map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-[11px] text-app-gray-500">{item.label}</dt>
              <dd title={item.full} className="numeric truncate text-[13px] font-semibold text-app-gray-900">{item.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <dl className="mt-3 grid gap-x-6 sm:grid-cols-2">
        {profile.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-3 py-1.5">
            <dt className="shrink-0 text-[13px] text-app-gray-500">{item.label}</dt>
            <dd title={item.full} className="numeric min-w-0 truncate text-right text-[13px] font-semibold text-app-gray-900">{item.value}</dd>
          </div>
        ))}
      </dl>
      {instrument.description ? (
        <p className="mt-3 break-words [overflow-wrap:anywhere] border-t border-app-gray-100 pt-3 text-[13px] leading-relaxed whitespace-pre-wrap text-app-gray-600">
          {instrument.description}
        </p>
      ) : null}
      {instrument.tags.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {instrument.tags.map((tag) => (
            <span
              key={tag}
              className="max-w-full break-all rounded-lg bg-app-gray-100 px-2 py-1 text-[12px] font-medium text-app-gray-600"
            >
              #{tag}
            </span>
          ))}
        </div>
      ) : null}
    </Surface>
  );
});
