"use client";

import { useSyncExternalStore } from "react";

export function createMediaQueryHook(media: string, serverValue: boolean) {
  function subscribe(onChange: () => void) {
    const query = window.matchMedia(media);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  const getSnapshot = () => window.matchMedia(media).matches;
  const getServerSnapshot = () => serverValue;
  return function useMediaQuery() {
    return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  };
}
