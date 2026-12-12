"use client";

import { preloadLineChart } from "@/components/price-chart";
import { preloadCandleChart } from "@/components/candle-chart";
import Link from "next/link";
import { useCallback, useEffect, useMemo, memo } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Clock } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import {
  BackLink,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  SkeletonRows,
  Surface,
} from "@/components/primitives";
import { GuestDetailsNotice } from "@/components/guest";
import { errorMessage } from "@/lib/api";
import { resolveAccountId } from "@/lib/accounts";
import { findPosition, useAccounts, usePortfolio } from "@/lib/hooks/accounts";
import { useInstrument } from "@/lib/hooks/market";
import { canonicalSymbol as normalizeSymbol } from "@/lib/market-cache";
import { SymbolTrades } from "./symbol-trades";
import { updatePreferences, usePreferences } from "@/lib/preferences";
import type { Instrument } from "@/lib/types";
import { useSymbolChartControls, IntervalPicker } from "./symbol-chart-controls";
import { SymbolChartPanel } from "./symbol-chart-panel";
import { SymbolOrderPanel } from "./symbol-order-panel";
import { SymbolHeader, SymbolStats } from "./symbol-stats";
import { SymbolTradeTape } from "./symbol-trade-tape";
import { orderAccountInputs } from "@/components/order/use-order-form";

const SymbolDisclosures = dynamic(
  () => import("@/components/symbol-disclosures").then((module) => module.SymbolDisclosures),
  { ssr: false, loading: () => <Surface><SkeletonRows rows={3} /></Surface> },
);
const SymbolHoldings = dynamic(
  () => import("@/components/symbol-holdings").then((module) => module.SymbolHoldings),
  { ssr: false, loading: () => <Surface><div className="h-[456px]"><SkeletonRows rows={4} /></div></Surface> },
);
const ManagerPanel = dynamic(
  () => import("@/components/manager/manager-tabs").then((module) => module.ManagerPanel),
  { ssr: false },
);
const ManagerTransferInbox = dynamic(
  () => import("@/components/manager/transfer-inbox").then((module) => module.ManagerTransferInbox),
  { ssr: false },
);

const SymbolManager = memo(function SymbolManager({ isManager, userId, ...instrument }: {
  isManager: boolean;
  userId: string;
} & Pick<Instrument, "symbol" | "name" | "description" | "tags">) {
  return isManager
    ? <ManagerPanel instrument={instrument} userId={userId} />
    : <ManagerTransferInbox instrument={instrument} userId={userId} />;
});

export function SymbolDetail() {
  const searchParams = useSearchParams();
  const symbol = normalizeSymbol(searchParams.get("symbol") ?? undefined) ?? "";
  const { user, status } = useAuth();
  const preferences = usePreferences();
  const selectedAccount = preferences?.selectedAccount;
  const onAccountChange = useCallback((accountId: string) => {
    if (user) updatePreferences({ selectedAccount: { userId: user.user_id, accountId } });
  }, [user]);
  // A guest gets the chart, ticker and public settings: no trades or disclosures requests.
  const guest = status === "anonymous";
  const controls = useSymbolChartControls();
  const { interval, intervals, updateInterval, settingsButton } = controls;
  const instrumentQuery = useInstrument(symbol || undefined);
  const canonicalSymbol = instrumentQuery.data?.symbol;
  const accountsQuery = useAccounts(status === "authenticated" && Boolean(canonicalSymbol));
  const accountList = status === "authenticated" ? accountsQuery.data ?? [] : [];
  const selectedAccountId = selectedAccount?.userId === user?.user_id ? selectedAccount?.accountId : undefined;
  const accountId = preferences !== null ? resolveAccountId(accountList, selectedAccountId) : "";
  const portfolioQuery = usePortfolio(
    accountId || undefined,
    status === "authenticated" && Boolean(canonicalSymbol) && Boolean(accountId),
  );
  const portfolio = portfolioQuery.data;
  const position = useMemo(() => findPosition(portfolio, canonicalSymbol ?? ""), [portfolio, canonicalSymbol]);
  useEffect(() => {
    if (!symbol) return;
    // Both candle modes share one module. The trade-only fallback can
    // load lazily unless we already know there are no intervals.
    if (interval !== undefined) preloadCandleChart();
    else if (!guest) preloadLineChart();
  }, [symbol, interval, guest]);
  if (!symbol) {
    return (
      <EmptyState
        title="종목을 선택해주세요"
        description="마켓에서 종목을 고르면 상세 정보를 볼 수 있어요"
        icon={<Clock aria-hidden="true" className="size-6" />}
        action={
          <Link
            href="/market"
            prefetch={false}
            className="text-[13px] font-semibold text-app-blue underline underline-offset-4"
          >
            마켓 보러가기
          </Link>
        }
      />
    );
  }

  if (!instrumentQuery.data) {
    const failed = instrumentQuery.isError;
    return (
      <div className="space-y-4">
        <PageHeader
          title={symbol}
          subtitle={failed ? "종목 정보를 확인하지 못했어요" : "종목 정보를 불러오는 중이에요"}
          back={<BackLink href="/market" label="마켓으로" />}
        />
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-6">
          <div className="min-w-0 space-y-4">
            <Surface>
              <p className="text-[13px] font-semibold text-app-gray-500">현재가</p>
              <p className="my-2 text-[30px] font-extrabold text-app-gray-300">—</p>
              <IntervalPicker intervals={intervals} interval={interval} onChange={updateInterval} settings={settingsButton} />
              <div className="mt-2">
                {failed ? (
                  <ErrorBlock message={errorMessage(instrumentQuery.error)} onRetry={() => void instrumentQuery.refetch()} />
                ) : (
                  <LoadingBlock className="h-[300px] rounded-xl bg-app-gray-50 py-0" label="차트 불러오는 중" />
                )}
              </div>
            </Surface>
            {["종목 정보", "공시"].map((title) => (
              <Surface key={title}>
                <h2 className="mb-2 text-[17px] font-bold text-app-gray-900">{title}</h2>
                {failed ? <p className="text-[13px] text-app-gray-500">종목 정보를 확인하면 표시돼요</p> : <SkeletonRows rows={2} />}
              </Surface>
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-4 self-start">
            <Surface className="space-y-4">
              <h2 className="text-[17px] font-bold text-app-gray-900">주문</h2>
              <p role="status" className="text-[13px] text-app-gray-500">{failed ? "종목 정보를 확인한 뒤 주문할 수 있어요" : "종목 정보를 확인하고 있어요"}</p>
              <button type="button" disabled className="h-12 w-full rounded-xl bg-app-gray-100 text-[15px] font-semibold text-app-gray-400 pressable">주문 준비 중</button>
            </Surface>
            <Surface>
              <h2 className="mb-2 text-[17px] font-bold text-app-gray-900">최근 체결</h2>
              {failed ? <p className="text-[13px] text-app-gray-500">종목 정보를 확인하면 표시돼요</p> : <SkeletonRows rows={3} />}
            </Surface>
          </div>
        </div>
      </div>
    );
  }

  const instrument = instrumentQuery.data;
  const isManager = Boolean(
    instrument.manager_user_id && user && instrument.manager_user_id === user.user_id,
  );

  return (
    <SymbolTrades symbol={instrument.symbol} hydrated={controls.intervalHydrated}>
      <div className="space-y-4">
        <SymbolHeader
          state={instrument.state}
          halt_reason={instrument.halt_reason}
          halted_until={instrument.halted_until}
          name={instrument.name}
          symbol={instrument.symbol}
          icon_url={instrument.icon_url}
        />

        {/* Desktop: the right column spans both rows so the left column flows
            without gaps; mobile stacks chart/info, trades, then disclosures. */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] xl:gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
            <SymbolChartPanel
              instrument={instrument}
              controls={controls}
              accountId={accountId}
              position={position}
              authenticated={status === "authenticated"}
            />
            <SymbolStats
              low={instrument.low}
              high={instrument.high}
              curve_spot_price={instrument.curve_spot_price}
              open={instrument.open}
              volume_shares={instrument.volume_shares}
              volume_credit={instrument.volume_credit}
              locked_supply={instrument.locked_supply}
              market_value={instrument.market_value}
              holder_count={instrument.holder_count}
              circulating_supply={instrument.circulating_supply}
              total_supply={instrument.total_supply}
              listed_at={instrument.listed_at}
              description={instrument.description}
              tags={instrument.tags}
            />
            <SymbolHoldings key={symbol} symbol={symbol} />
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto">
            <SymbolOrderPanel
              symbol={instrument.symbol}
              state={instrument.state}
              curve_spot_price={instrument.curve_spot_price}
              {...orderAccountInputs({ accountId, accounts: accountsQuery, portfolio: portfolioQuery, onAccountChange }, position)}
            />
            {guest ? null : <SymbolTradeTape />}
          </div>

          <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-2">
            {guest ? <GuestDetailsNotice /> : <SymbolDisclosures symbol={instrument.symbol} />}

            {user ? (
              <SymbolManager
                key={instrument.symbol}
                isManager={isManager}
                userId={user.user_id}
                symbol={instrument.symbol}
                name={instrument.name}
                description={instrument.description}
                tags={instrument.tags}
              />
            ) : null}
          </div>
        </div>
      </div>
    </SymbolTrades>
  );
}
