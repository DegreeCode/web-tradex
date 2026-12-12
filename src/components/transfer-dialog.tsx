"use client";

import { Suspense } from "react";
import { Dialog, DialogContent } from "./ui/dialog";
import { preloadable } from "./preloadable";

const transferForm = preloadable(() => import("./transfer-form").then(module => module.TransferForm));
export const preloadTransferForm = transferForm.preload;

export function TransferDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Suspense fallback={null}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl">
          <transferForm.Component onDone={() => onOpenChange(false)} />
        </DialogContent>
      </Suspense>
    </Dialog>
  );
}
