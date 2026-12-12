"use client";

import { Suspense } from "react";
import { LoadingBlock } from "@/components/primitives";
import { SymbolDetail } from "./symbol-detail";

export default function SymbolPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <SymbolDetail />
    </Suspense>
  );
}
