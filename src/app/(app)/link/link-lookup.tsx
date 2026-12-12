"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { consumeLinkCode } from "@/lib/navigation";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { Surface } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage, postData } from "@/lib/api";
import { DEVICE_LINK_LOOKUP_PATH, normalizeUserCode, type DeviceLinkLookup } from "@/lib/device-link";
import { OutcomeView, type Outcome } from "./approval-outcome";

export function LinkApproval() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { linkedScope } = useAuth();
  // The approval address keeps the code in the fragment so it is not sent in
  // Referer headers or access logs; older links may still use a query string.
  const [codeInput, setCodeInput] = useState(() => {
    if (typeof window === "undefined") return searchParams.get("code") ?? "";
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return fragment.get("code") ?? searchParams.get("code") ?? "";
  });
  useEffect(() => {
    let cancelled = false;
    // Defer the hand-off until mount commits; a discarded render must not consume it.
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const saved = consumeLinkCode();
      if (saved) setCodeInput((current) => current || saved);
    });
    return () => { cancelled = true; };
  }, []);
  // A short-lived credential should not linger in the address bar or history.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const hadCode = url.searchParams.has("code") || /(?:^#|&)code=/.test(url.hash);
    if (!hadCode) return;
    url.searchParams.delete("code");
    url.hash = "";
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
  }, []);
  const [code, setCode] = useState<string | null>(null);
  const [lookup, setLookup] = useState<DeviceLinkLookup | null>(null);
  const [ApprovalForm, setApprovalForm] = useState<typeof import("./approval-form").ApprovalForm | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function runLookup(raw: string) {
    if (lookingUp) return;
    const normalized = normalizeUserCode(raw);
    if (!normalized) {
      toast.error("코드 8자리를 확인해주세요. 0, 1, I, L, O는 쓰지 않아요");
      return;
    }
    setLookingUp(true);
    try {
      const [result, module] = await Promise.all([
        postData<DeviceLinkLookup>(DEVICE_LINK_LOOKUP_PATH, { user_code: normalized }),
        import("./approval-form"),
      ]);
      setApprovalForm(() => module.ApprovalForm);
      setCode(normalized);
      setLookup(result);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setLookingUp(false);
    }
  }

  function reset() {
    setCode(null);
    setLookup(null);
    setOutcome(null);
    setCodeInput("");
  }

  function finish(next: Outcome) {
    setOutcome(next);
    void queryClient.invalidateQueries({ queryKey: ["sessions"] });
  }

  if (linkedScope) {
    return (
      <Surface>
        <p className="text-[14px] font-semibold text-app-gray-900">연결된 기기에서는 승인할 수 없어요</p>
        <p className="mt-1 text-[13px] leading-relaxed break-keep text-app-gray-500">
          패스키로 로그인한 기기에서 승인해주세요. 연결된 기기가 다른 기기를 다시 연결할 수는 없어요.
        </p>
      </Surface>
    );
  }

  if (outcome) return <OutcomeView outcome={outcome} onAgain={reset} />;

  return (
    <div className="space-y-3">
      <Surface>
        <h2 className="text-[15px] font-bold text-app-gray-900">연결 코드</h2>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void runLookup(codeInput);
          }}
        >
          <Input
            value={code ?? codeInput}
            onChange={(event) => setCodeInput(event.target.value)}
            readOnly={code !== null}
            aria-label="연결 코드"
            placeholder="XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            className="numeric h-11 flex-1 rounded-xl text-[17px] font-bold tracking-[0.12em] uppercase"
          />
          {code === null ? (
            <Button
              type="submit"
              disabled={lookingUp}
              className="h-11 rounded-xl bg-app-blue px-4 text-[14px] font-bold text-white hover:bg-app-blue-hover pressable"
            >
              {lookingUp ? "확인 중…" : "확인"}
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={reset} className="h-11 rounded-xl px-4 text-[14px]">
              다시 입력
            </Button>
          )}
        </form>
        <p className="mt-2 text-[12px] leading-relaxed break-keep text-app-gray-500">
          로그인할 기기 화면에 보이는 코드예요. 승인 주소로 열었다면 자동으로 채워져요.
        </p>
      </Surface>

      {code && lookup && ApprovalForm ? (
        <ApprovalForm key={code} code={code} lookup={lookup} onDone={finish} onExpired={reset} />
      ) : null}
    </div>
  );
}
