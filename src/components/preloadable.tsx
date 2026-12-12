"use client";

import { lazy, type ComponentType } from "react";

// Import during an existing request or on interaction intent. A warm leaf can
// then render synchronously, including on the first open of a focus trap.
export function preloadable<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let resolved: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;

  function request() {
    pending ??= load().then(component => {
      resolved = component;
      return component;
    }).catch(error => {
      pending = undefined;
      throw error;
    });
    return pending;
  }

  const Lazy = lazy(() => request().then(component => ({ default: component })));

  function Component(props: Props) {
    const Loaded = resolved ?? Lazy;
    return <Loaded {...props} />;
  }

  function preload() {
    // A failed speculative load can be retried when the leaf is needed.
    void request().catch(() => {});
  }

  return { Component, preload };
}
