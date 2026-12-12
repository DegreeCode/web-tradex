"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useExchangeInfo, iconPolicyError, tagPolicyError } from "@/lib/exchange-info";
import { IconUrlField, IconRequestHistory } from "@/components/symbol-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api";
import { useUpdateMetadata } from "@/lib/hooks/symbols";
import type { Instrument } from "@/lib/types";

export function MetadataSection({ instrument }: { instrument: Pick<Instrument, "symbol" | "name" | "description" | "tags"> }) {
  const { data: exchangeInfo } = useExchangeInfo();
  const [name, setName] = useState(instrument.name);
  const [description, setDescription] = useState(instrument.description);
  const [tags, setTags] = useState(instrument.tags.join(", "));
  const [iconUrl, setIconUrl] = useState("");
  const update = useUpdateMetadata(instrument.symbol);

  function submit() {
    if (update.isPending) return;
    if (!name.trim()) {
      toast.error("종목 이름을 입력해주세요");
      return;
    }
    const parsedTags = tags.split(",").map((tag) => tag.trim()).filter(Boolean);
    const policyError = tagPolicyError(parsedTags, exchangeInfo?.metadata) || iconPolicyError(iconUrl, exchangeInfo?.metadata);
    if (policyError) { toast.error(policyError); return; }
    update.mutate(
      { name: name.trim(), description, tags: parsedTags, ...(iconUrl.trim() ? { icon_url: iconUrl.trim() } : {}) },
      {
        onSuccess: () => {
          toast.success(iconUrl.trim() ? (exchangeInfo?.metadata.icon_requires_approval ? "종목 정보를 저장하고 아이콘 심사를 요청했어요" : "종목 정보와 아이콘을 저장했어요") : "종목 정보를 수정했어요");
          setIconUrl("");
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="metadata-name">종목 이름</Label>
        <Input
          id="metadata-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-11 rounded-xl"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="metadata-description">설명</Label>
        <Textarea
          id="metadata-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
          className="rounded-xl"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="metadata-tags">태그 (선택)</Label>
        <Input
          id="metadata-tags"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          placeholder="게임, 테크 (쉼표로 구분)"
          className="h-11 rounded-xl"
        />
        <p className="text-[12px] text-app-gray-500">
          비워서 저장하면 기존 태그를 모두 삭제해요.
          {exchangeInfo && ` 최대 ${exchangeInfo.metadata.max_tags}개, 태그당 ${exchangeInfo.metadata.tag_max_bytes}바이트 (${exchangeInfo.metadata.tag_encoding})까지 입력할 수 있어요.`}
        </p>
      </div>
      <IconUrlField value={iconUrl} onChange={setIconUrl} />
      <Button
        type="button"
        onClick={submit}
        disabled={update.isPending}
        className="h-11 w-full rounded-xl bg-app-blue text-[14px] font-bold text-white hover:bg-app-blue-hover pressable"
      >
        {update.isPending ? "저장 중…" : "저장하기"}
      </Button>
      <IconRequestHistory symbol={instrument.symbol} />
    </div>
  );
}
