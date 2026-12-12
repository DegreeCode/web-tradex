"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Search, X } from "lucide-react";

import { InstrumentList } from "@/components/instrument-list";
import { EmptyState, ErrorBlock, LoadMoreButton, PageHeader, SkeletonRows } from "@/components/primitives";
import { Segmented } from "@/components/segmented";
import { errorMessage } from "@/lib/api";
import { useInstruments, useTickerOrder } from "@/lib/hooks/market";
import { createMarketIndex } from "./search-index";
import type { TickerSort } from "@/lib/types";

const SORT_OPTIONS: { value: TickerSort; label: string }[] = [
  { value: "recent", label: "최근 상장" },
  { value: "popular", label: "인기순" },
  { value: "market_value", label: "시가총액순" },
  { value: "volume", label: "거래량순" },
  { value: "gainers", label: "상승률순" },
  { value: "losers", label: "하락률순" },
];

const INITIAL_VISIBLE = 25;
const VISIBLE_STEP = 25;
const MAX_VISIBLE = 100;

export default function MarketPage() {
  const instrumentsQuery = useInstruments();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<TickerSort>("recent");
  const [revealState, setRevealState] = useState({ key: "recent:", count: INITIAL_VISIBLE });
  const tickerOrderQuery = useTickerOrder(sort);

  const instruments = useMemo(() => instrumentsQuery.data ?? [], [instrumentsQuery.data]);
  const [selectIndex] = useState(createMarketIndex);
  const index = useMemo(() => selectIndex(instruments), [selectIndex, instruments]);
  const ranked = useMemo(() => new Set(tickerOrderQuery.data), [tickerOrderQuery.data]);
  const ordered = useMemo(() => {
    const slots: number[] = [];
    for (const symbol of ranked) {
      const slot = index.positions.get(symbol);
      if (slot !== undefined) slots.push(slot);
    }
    index.rows.forEach((row, slot) => {
      if (!ranked.has(row.symbol)) slots.push(slot);
    });
    return slots;
  }, [index, ranked]);
  const filtered = useMemo(() => {
    const term = deferredQuery.trim().toLowerCase();
    return term ? ordered.filter(slot => index.rows[slot].terms.some(text => text.includes(term))) : ordered;
  }, [deferredQuery, ordered, index]);

  const revealKey = `${sort}:${deferredQuery}`;
  const visibleCount = revealState.key === revealKey ? revealState.count : INITIAL_VISIBLE;
  const visible = filtered.slice(0, Math.min(visibleCount, MAX_VISIBLE)).map(slot => instruments[slot]);
  const canShowMore = visibleCount < Math.min(filtered.length, MAX_VISIBLE);

  function handleShowMore() {
    if (visibleCount < Math.min(filtered.length, MAX_VISIBLE)) {
      setRevealState({
        key: revealKey,
        count: Math.min(visibleCount + VISIBLE_STEP, MAX_VISIBLE),
      });
    }
  }

  const { tradingCount } = index;

  return (
    <div className="space-y-4">
      <PageHeader
        title="마켓"
        subtitle={instrumentsQuery.isLoading ? "종목 정보를 불러오는 중이에요" : `거래중 ${tradingCount}개 · 전체 ${instruments.length}개 종목`}
      />

      <div role="search" className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-app-gray-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="종목명, 심볼, 태그로 검색"
          aria-label="종목 검색"
          enterKeyHint="search"
          autoComplete="off"
          className="h-12 w-full rounded-xl bg-card pr-11 pl-10 text-base text-app-gray-900 shadow-card outline-none placeholder:text-app-gray-400 focus:ring-2 focus:ring-app-blue/30 md:text-[14px] [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="검색어 지우기"
            className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-app-gray-400 hover:bg-app-gray-100 hover:text-app-gray-600"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>

      <Segmented<TickerSort>
        value={sort}
        onChange={setSort}
        options={SORT_OPTIONS}
        ariaLabel="정렬 기준"
        className="grid-cols-3! sm:grid-cols-6!"
      />

      {tickerOrderQuery.isLoading ? (
        <p role="status" className="text-[12px] text-app-gray-500">정렬 순위를 불러오는 중이에요</p>
      ) : tickerOrderQuery.isError ? (
        <ErrorBlock message={errorMessage(tickerOrderQuery.error)} onRetry={() => void tickerOrderQuery.refetch()} />
      ) : null}

      {instrumentsQuery.isLoading ? (
        <SkeletonRows rows={6} />
      ) : instrumentsQuery.isError && instruments.length === 0 ? (
        <ErrorBlock
          message={errorMessage(instrumentsQuery.error)}
          onRetry={() => void instrumentsQuery.refetch()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="조건에 맞는 종목이 없어요"
          description={query ? "다른 검색어로 시도해보세요" : "아직 상장된 종목이 없어요"}
        />
      ) : (
        <>
          <InstrumentList instruments={visible} twoColumn />
          <LoadMoreButton hasMore={canShowMore} onLoad={handleShowMore} />
          {!canShowMore && filtered.length > MAX_VISIBLE ? (
            <p className="text-center text-[12px] text-app-gray-500">
              상위 {MAX_VISIBLE}개 종목까지 보여드려요. 검색어로 더 좁혀보세요.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
