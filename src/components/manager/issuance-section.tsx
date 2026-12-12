"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useExchangeInfo } from "@/lib/exchange-info";
import { DataRow } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage, isApiError } from "@/lib/api";
import {
  fmtCredit,
  fmtDateTime,
  fmtPercentFromPPM,
  fmtPrice,
  fmtQuantity,
  isDecimalInput,
  isPositiveDecimal,
} from "@/lib/format";
import { useCreateIssuance, useIssuancePreview } from "@/lib/hooks/symbols";
import type { Instrument, IssuancePreview } from "@/lib/types";

function issuanceRejection(preview: IssuancePreview, maxDilutionPpm: number | undefined): string {
  if (preview.cooldown_until) {
    return `상장 직후 발행 금지 기간이거나 직전 발행 후 쿨다운 중이에요. ${fmtDateTime(preview.cooldown_until)}부터 발행할 수 있어요.`;
  }
  const limit = maxDilutionPpm !== undefined ? `(${fmtPercentFromPPM(maxDilutionPpm)})` : "";
  return `가격 희석이 한도${limit}를 넘어요. 예치 금액을 최대 예치 가능 금액 이하로 줄여주세요.`;
}

export function IssuanceSection({ instrument }: { instrument: Pick<Instrument, "symbol" | "name" | "description" | "tags"> }) {
  const { data: exchangeInfo } = useExchangeInfo();
  const maxDilutionPpm = exchangeInfo?.listing.issuance_max_price_dilution_ppm;
  const cooldownHours = exchangeInfo?.listing.issuance_cooldown_hours;
  const postListingHours = exchangeInfo?.listing.issuance_post_listing_block_hours;
  const [deposit, setDeposit] = useState("");
  const [debouncedDeposit, setDebouncedDeposit] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedDeposit(deposit);
    }, 400);
    return () => clearTimeout(timer);
  }, [deposit]);

  const activeDeposit = deposit === debouncedDeposit ? debouncedDeposit : "";
  const preview = useIssuancePreview(instrument.symbol, activeDeposit);
  const issuance = useCreateIssuance(instrument.symbol);

  function submit() {
    if (issuance.isPending) return;
    if (!isDecimalInput(deposit, 16) || !isPositiveDecimal(deposit)) {
      toast.error("발행 금액을 입력해주세요");
      return;
    }
    issuance.mutate(deposit, {
      onSuccess: (result) => {
        toast.success(
          `발행 완료 · 총 발행량 ${fmtQuantity(result.total_supply_after)}주`,
        );
        setDeposit("");
        setDebouncedDeposit("");
      },
      onError: (error) => toast.error(errorMessage(error)),
    });
  }

  const isStale =
    deposit !== debouncedDeposit ||
    preview.isLoading ||
    preview.isFetching;
  const data = isStale ? null : preview.data;
  const previewError =
    !isStale && preview.isError && isApiError(preview.error) && preview.error.code !== "NOT_FOUND"
      ? errorMessage(preview.error)
      : null;

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-relaxed text-app-gray-500">
        Credit을 예치하면 커브 용량이 늘어나고 새 주식이 발행돼요. 발행된 주식은 상장 때 정한 락업
        비율대로 락업과 풀에 배분돼요.
        {maxDilutionPpm !== undefined ? ` 한 번에 가격을 ${fmtPercentFromPPM(maxDilutionPpm)}까지 희석할 수 있고,` : ""}
        {cooldownHours !== undefined ? ` 발행 후 ${cooldownHours}시간 동안은 다시 발행할 수 없어요.` : ""}
        {postListingHours ? ` 상장 후 ${postListingHours}시간 동안은 발행할 수 없어요.` : ""}
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="issuance-deposit">예치 금액 (Credit)</Label>
        <Input
          id="issuance-deposit"
          value={deposit}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "" || isDecimalInput(next, 16)) setDeposit(next);
          }}
          inputMode="decimal"
          placeholder="0"
          className="numeric h-11 rounded-xl"
        />
      </div>

      {data ? (
        <div className="rounded-xl bg-app-gray-50 p-3">
          <DataRow label="발행 후 가격" value={fmtPrice(data.price_after)} />
          <DataRow label="현재 가격" value={fmtPrice(data.price_before)} />
          <DataRow label="가격 희석" value={fmtPercentFromPPM(data.price_dilution_ppm)} />
          <DataRow label="공급 증가 (참고)" value={fmtPercentFromPPM(data.supply_increase_ppm)} />
          <DataRow label="24시간 공급 증가 (참고)" value={fmtPercentFromPPM(data.rolling_24h_supply_increase_ppm)} />
          <DataRow label="최대 예치 가능" value={`${fmtCredit(data.maximum_acceptable_deposit, 4)} Credit`} />
          {!data.accepted ? (
            <p className="mt-2 text-[12px] font-medium text-app-red">
              {issuanceRejection(data, maxDilutionPpm)}
            </p>
          ) : null}
        </div>
      ) : null}
      {previewError ? <p role="alert" className="text-[12px] text-app-red">{previewError}</p> : null}

      <Button
        type="button"
        onClick={submit}
        disabled={
          issuance.isPending ||
          !deposit ||
          !isPositiveDecimal(deposit) ||
          (data ? !data.accepted : false)
        }
        className="h-11 w-full rounded-xl bg-app-blue text-[14px] font-bold text-white hover:bg-app-blue-hover pressable"
      >
        {issuance.isPending ? "발행 중…" : "추가 발행하기"}
      </Button>
    </div>
  );
}
