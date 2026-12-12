"use client";

import { useState, useMemo } from "react";
import { FileText } from "lucide-react";
import { ErrorBlock, LoadMoreButton, SkeletonRows, Surface } from "@/components/primitives";
import { errorMessage } from "@/lib/api";
import { fmtRelative } from "@/lib/format";
import { useDisclosures } from "@/lib/hooks/disclosures";
import type { Disclosure } from "@/lib/types";
import { DISCLOSURE_PRESENTATION, FALLBACK_DISCLOSURE, ownValue, DISCLOSURE_TONE_CLASS } from "./disclosures/catalog";
import { disclosureSummary } from "./disclosures/details";
import { DisclosureDetailDialog } from "./disclosures/detail-dialog";

export function SymbolDisclosures({ symbol }: { symbol: string }) {
  const [selectedDisclosure, setSelectedDisclosure] = useState<Disclosure | null>(null);
  const disclosuresQuery = useDisclosures({ symbol, limit: 10 });
  const pages = disclosuresQuery.data?.pages;
  const disclosures = useMemo(() => pages?.flatMap((page) => page.data) ?? [], [pages]);

  return (
    <>
      <Surface>
        <h2 className="mb-2 flex items-center gap-2 text-[17px] font-bold tracking-[-0.02em] text-app-gray-900">
          <FileText aria-hidden="true" className="size-4 text-app-gray-400" />
          공시
        </h2>
        {disclosuresQuery.isLoading ? (
          <SkeletonRows rows={2} />
        ) : disclosuresQuery.isError && disclosures.length === 0 ? (
          <ErrorBlock message={errorMessage(disclosuresQuery.error)} onRetry={() => void disclosuresQuery.refetch()} />
        ) : disclosures.length === 0 ? (
          <p className="text-[13px] text-app-gray-400">아직 공시가 없어요</p>
        ) : (
          <div className="space-y-2">
            {disclosures.map((disclosure) => {
              const presentation = ownValue(DISCLOSURE_PRESENTATION, disclosure.type) ?? FALLBACK_DISCLOSURE;
              const tone = DISCLOSURE_TONE_CLASS[presentation.tone];
              const Icon = presentation.icon;
              const summary = disclosureSummary(disclosure);
              return (
                <button
                  key={disclosure.disclosure_id}
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setSelectedDisclosure(disclosure)}
                  className="group flex w-full items-start gap-3 rounded-xl border border-app-gray-100 bg-card p-3 text-left transition hover:border-app-gray-200 hover:bg-app-gray-50 focus-visible:ring-2 focus-visible:ring-app-blue focus-visible:outline-none"
                >
                  <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${tone.icon}`} aria-hidden="true">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${tone.badge}`}>
                        {presentation.title}
                      </span>
                      <span className="text-[11px] text-app-gray-400">
                        {fmtRelative(disclosure.occurred_at)}
                      </span>
                    </span>
                    <span className="mt-1 block text-[13px] font-medium text-app-gray-800">
                      {presentation.description}
                    </span>
                    {summary ? (
                      <span className="numeric mt-1 block truncate text-[12px] text-app-gray-500">{summary}</span>
                    ) : null}
                  </span>
                </button>
              );
            })}
            <LoadMoreButton
              hasMore={disclosuresQuery.hasNextPage}
              loading={disclosuresQuery.isFetchingNextPage}
              onLoad={() => void disclosuresQuery.fetchNextPage()}
              label="공시 더보기"
              className="h-10 bg-app-gray-50 text-[12px] shadow-none hover:bg-app-gray-100"
            />
          </div>
        )}
      </Surface>

      <DisclosureDetailDialog symbol={symbol} selectedDisclosure={selectedDisclosure} onClose={() => setSelectedDisclosure(null)} />
    </>
  );
}
