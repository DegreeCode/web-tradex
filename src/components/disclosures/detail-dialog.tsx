"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import type { Disclosure } from "@/lib/types";
import { DISCLOSURE_PRESENTATION, FALLBACK_DISCLOSURE, ownValue, DISCLOSURE_TONE_CLASS } from "./catalog";
import { disclosureDetails } from "./details";

export function DisclosureDetailDialog({ selectedDisclosure, symbol, onClose }: {
  selectedDisclosure: Disclosure | null;
  symbol: string;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={Boolean(selectedDisclosure)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {selectedDisclosure ? <DisclosureContent disclosure={selectedDisclosure} symbol={symbol} /> : null}
    </Dialog>
  );
}

function DisclosureContent({ disclosure, symbol }: { disclosure: Disclosure; symbol: string }) {
  const presentation = ownValue(DISCLOSURE_PRESENTATION, disclosure.type) ?? FALLBACK_DISCLOSURE;
  const tone = DISCLOSURE_TONE_CLASS[presentation.tone];
  const Icon = presentation.icon;
  const details = disclosureDetails(disclosure);
  return (
    <DialogContent className="max-h-[min(620px,calc(100vh-2rem))] overflow-y-auto sm:max-w-lg">
      <DialogHeader className="pr-8">
        <div className="flex items-center gap-3">
          <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tone.icon}`} aria-hidden="true">
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle>{presentation.title}</DialogTitle>
            <DialogDescription className="mt-1">{presentation.description}</DialogDescription>
          </div>
        </div>
      </DialogHeader>
      <div className="rounded-xl bg-app-gray-50 px-3 py-2.5">
        <p className="text-[12px] font-semibold text-app-gray-500">{disclosure.symbol || symbol}</p>
        <p className="mt-0.5 text-[12px] text-app-gray-400">
          {fmtDateTime(disclosure.occurred_at)} · {fmtRelative(disclosure.occurred_at)}
        </p>
      </div>
      {details.length > 0 ? (
        <div className="divide-y divide-app-gray-100 rounded-xl border border-app-gray-100 px-3">
          {details.map((detail) => (
            <div key={`${detail.label}-${detail.value}`} className="flex items-start justify-between gap-4 py-2.5">
              <span className="shrink-0 text-[13px] text-app-gray-500">{detail.label}</span>
              <span className="numeric max-w-[70%] text-right text-[13px] font-medium break-words text-app-gray-900">
                {detail.value}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-app-gray-50 px-3 py-3 text-[13px] text-app-gray-500">
          자세한 내용은 공시 원문에서 확인할 수 있어요.
        </p>
      )}
    </DialogContent>
  );
}
