import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal-document";
import { TERMS_EFFECTIVE_DATE } from "@/lib/legal";
import { general } from "./articles/general";
import { market } from "./articles/market";
import { memberTerms } from "./articles/member-terms";

export const metadata: Metadata = {
  title: "이용약관",
};

const SECTIONS = [...general, ...market, ...memberTerms];

export default function TermsPage() {
  return (
    <LegalDocument
      title="이용약관"
      effectiveDate={TERMS_EFFECTIVE_DATE}
      intro={
        <p>
          TradeX는 실제 돈이 오가지 않는 모의 투자 서비스예요. 가입하기 전에 서비스를 어떻게
          운영하는지, 회원이 지켜야 할 것은 무엇인지 확인해주세요.
        </p>
      }
      sections={SECTIONS}
      closing={<p>부칙: 이 약관은 {TERMS_EFFECTIVE_DATE}부터 시행해요.</p>}
    />
  );
}
