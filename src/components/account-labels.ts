"use client";

import { useMemo } from "react";
import type { Account } from "@/lib/types";

export function useAccountLabels(accounts?: readonly Account[]) {
  return useMemo(() => {
    const labels = new Map<string, string>();
    if (!accounts) return labels;
    const extras = accounts.reduce((count, account) => count + Number(!account.is_primary), 0);
    let ordinal = 0;
    for (const account of accounts) {
      if (account.is_primary) labels.set(account.account_id, "대표 계좌");
      else {
        ordinal++;
        labels.set(account.account_id, extras > 1 ? `추가 계좌 ${ordinal}` : "추가 계좌");
      }
    }
    return labels;
  }, [accounts]);
}
