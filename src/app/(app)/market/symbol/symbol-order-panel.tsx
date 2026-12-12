"use client";

import { memo } from "react";
import { ResponsiveOrderFields } from "@/components/responsive-order-form";

// Only values displayed by the form cross this boundary. Trade tape updates
// can change the instrument's last execution without changing its spot price.
export const SymbolOrderPanel = memo(ResponsiveOrderFields);
