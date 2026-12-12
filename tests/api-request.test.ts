import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceSessionGeneration, apiData, apiPage, ApiError, clearIdempotencyKeys, configureStepUp, errorMessage, postIdempotentData,
} from "../src/lib/api";

test("a longer request timeout survives the default cutoff and still aborts at its deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal: AbortSignal | null = null;
  t.mock.method(
    globalThis,
    "fetch",
    (_url: string, options: RequestInit) =>
      new Promise((_resolve, reject) => {
        signal = options.signal as AbortSignal;
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("aborted", "AbortError")),
          { once: true },
        );
      }),
  );
  const pending = apiData("/api/v1/notifications/read-all", {
    method: "POST",
    timeoutMs: 65000,
  });
  const rejected = assert.rejects(
    pending,
    (err) => err instanceof ApiError && err.code === "NETWORK_ERROR",
  );
  t.mock.timers.tick(10000);
  assert.equal((signal as unknown as AbortSignal).aborted, false);
  t.mock.timers.tick(55000);
  assert.equal((signal as unknown as AbortSignal).aborted, true);
  await rejected;
});

test("external cancellation preserves its reason instead of becoming a retryable network error", async (t) => {
  t.mock.method(globalThis, "fetch", (_url: string, options: RequestInit) =>
    new Promise((_resolve, reject) => {
      const signal = options.signal as AbortSignal;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  );
  const controller = new AbortController();
  const reason = new Error("the page was closed");
  const pending = apiData("/api/v1/me", { signal: controller.signal });
  controller.abort(reason);
  await assert.rejects(pending, (error) => error === reason);
});

test("concurrent copies of one mutation share a request, while a completed action can be repeated", async (t) => {
  t.after(clearIdempotencyKeys);
  let calls = 0;
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    calls += 1;
    keys.push((options.headers as Record<string, string>)["Idempotency-Key"]);
    return Response.json({ data: { order_id: "order_1" } });
  });
  const action = () => postIdempotentData("/api/v1/orders", { quantity: "1" });
  const [first, second] = await Promise.all([action(), action()]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);
  await action();
  assert.equal(calls, 2);
  assert.notEqual(keys[0], keys[1]);
});

test("uncertain mutations reuse their key until the authenticated session is cleared", async (t) => {
  t.after(clearIdempotencyKeys);
  t.mock.timers.enable({ apis: ["Date"] });
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    keys.push((options.headers as Record<string, string>)["Idempotency-Key"]);
    if (keys.length < 3) throw new TypeError("connection lost after the request was sent");
    return Response.json({ data: { transfer_id: "transfer_1" } });
  });
  const action = () => postIdempotentData("/api/v1/transfers", { amount: "1" });
  await assert.rejects(action(), (error) => error instanceof ApiError && error.code === "NETWORK_ERROR");
  t.mock.timers.tick(2 * 86_400_000);
  await assert.rejects(action(), ApiError);
  assert.equal(keys[0], keys[1]);
  clearIdempotencyKeys();
  await action();
  assert.notEqual(keys[1], keys[2]);
});

test("an in-progress mutation keeps its key so a retry cannot duplicate it", async (t) => {
  t.after(clearIdempotencyKeys);
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    keys.push((options.headers as Record<string, string>)["Idempotency-Key"]);
    if (keys.length === 1) {
      return Response.json({ error: { code: "IDEMPOTENCY_IN_PROGRESS" } }, { status: 409 });
    }
    return Response.json({ data: { status: "ok" } });
  });
  const action = () => postIdempotentData("/api/v1/orders", { quantity: "1" });
  await assert.rejects(action(), (error) => error instanceof ApiError && error.code === "IDEMPOTENCY_IN_PROGRESS");
  await action();
  assert.equal(keys[0], keys[1], "the original request may still commit");
});

test("timeouts and an interrupted retry preserve the transfer key until the first success", async (t) => {
  t.after(clearIdempotencyKeys);
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    keys.push((options.headers as Record<string, string>)["Idempotency-Key"]);
    if (keys.length === 1) return new Response(null, { status: 408 });
    if (keys.length === 2) return Response.json({ error: { code: "ACCESS_DENIED" } }, { status: 403 });
    return Response.json({ data: { transfer_id: "transfer_1" } });
  });
  const action = () => postIdempotentData("/api/v1/transfers", { amount: "1" });
  await assert.rejects(action(), { status: 408 });
  await Promise.all([action(), action()].map((retry) =>
    assert.rejects(retry, { status: 403, priorMutationUnresolved: true }),
  ));
  await action();
  assert.ok(keys[0]);
  assert.deepEqual(keys, [keys[0], keys[0], keys[0]]);
  await action();
  assert.notEqual(keys[3], keys[0]);
});

test("definitive rejection releases a mutation key for the next attempt", async (t) => {
  t.after(clearIdempotencyKeys);
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    keys.push((options.headers as Record<string, string>)["Idempotency-Key"]);
    return keys.length === 1
      ? Response.json({ error: { code: "INVALID_REQUEST" } }, { status: 400 })
      : Response.json({ data: { status: "ok" } });
  });
  const action = () => postIdempotentData("/api/v1/me/accounts", {});
  await assert.rejects(action(), ApiError);
  await action();
  assert.notEqual(keys[0], keys[1]);
});

test("unknown API codes cannot resolve inherited object properties as messages", () => {
  for (const code of ["toString", "__proto__", "constructor"]) {
    assert.equal(errorMessage(new ApiError(500, code, "server message")), "server message");
  }
});

test("a large Retry-After cannot overflow a browser timer into an immediate retry", async (t) => {
  for (const retryAfter of ["9999999999", "Fri, 01 Jan 2100 00:00:00 GMT"]) {
    t.mock.method(globalThis, "fetch", async () =>
      Response.json({ error: { code: "RATE_LIMITED" } }, { status: 429, headers: { "Retry-After": retryAfter } }),
    );
    await assert.rejects(apiData("/api/v1/me"), (error) =>
      error instanceof ApiError && error.retryAfterMs === 2_147_483_647,
    );
  }
});

test("malformed pagination cannot restart a list from its first page", async (t) => {
  for (const page of [
    { has_more: true, next_cursor: null },
    { has_more: true, next_cursor: "" },
    { has_more: true, next_cursor: 123 },
    { has_more: false },
  ]) {
    t.mock.method(globalThis, "fetch", async () => Response.json({ data: [], page }));
    await assert.rejects(apiPage("/api/v1/orders"), (error) =>
      error instanceof ApiError && error.code === "INVALID_RESPONSE",
    );
  }
});

for (const [status, code, details, event] of [
  [401, "SESSION_INVALID", undefined, "tradex:session-expired"],
  [403, "SESSION_SCOPE_FORBIDDEN", { reason: "NETWORK_MISMATCH" }, "tradex:linked-network-changed"],
] as const) {
  test(`a delayed ${code} from a superseded session cannot control the current session`, async (t) => {
    const { QueryClient } = await import("@tanstack/react-query");
    const { refreshSession } = await import("../src/lib/hooks/session");
    const client = new QueryClient();
    t.after(() => client.clear());
    const previousWindow = globalThis.window;
    const browser = new EventTarget();
    Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
    t.after(() => Object.defineProperty(globalThis, "window", { configurable: true, value: previousWindow }));
    let events = 0;
    browser.addEventListener(event, () => { events += 1; });
    let respond!: (value: Response) => void;
    t.mock.method(globalThis, "fetch", () => new Promise<Response>((resolve) => { respond = resolve; }));
    const oldRequest = apiData("/api/v1/me/accounts");
    const rejection = assert.rejects(oldRequest, (error) => error instanceof ApiError && error.code === code);
    refreshSession(client);
    respond(Response.json({ error: { code, details } }, { status }));
    await rejection;
    assert.equal(events, 0, "the old response still rejects its caller, but cannot reset session B");
    const currentRequest = apiData("/api/v1/me/accounts");
    respond(Response.json({ error: { code, details } }, { status }));
    await assert.rejects(currentRequest, ApiError);
    assert.equal(events, 1, "the current session's refusal still reaches auth");
  });
}

const stepUpRequired = () => Response.json(
  { error: { code: "STEP_UP_REQUIRED", message: "passkey step-up required", details: { max_age_seconds: 300 } } },
  { status: 403 },
);

test("concurrent step-up refusals share one prompt and resend each mutation with its key", async (t) => {
  t.after(clearIdempotencyKeys);
  const attempts = new Map<string, (string | undefined)[]>();
  let stepUps = 0;
  t.after(configureStepUp(async () => {
    stepUps += 1;
  }));
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const keys = attempts.get(url) ?? [];
    keys.push((options.headers as Record<string, string>)["Idempotency-Key"]);
    attempts.set(url, keys);
    return keys.length === 1 ? stepUpRequired() : Response.json({ data: { status: "ok" } });
  });
  await Promise.all([
    postIdempotentData("/api/v1/transfers", { amount: "1" }),
    apiData("/api/v1/me/recovery-keys/rotate", { method: "POST", body: {} }),
  ]);
  assert.equal(stepUps, 1);
  const [transfer, rotate] = [...attempts.values()];
  assert.equal(transfer.length, 2);
  assert.ok(transfer[0]);
  assert.equal(transfer[1], transfer[0]);
  assert.equal(rotate.length, 2);
});

test("a declined step-up keeps the refusal, and step-up requests never recurse", async (t) => {
  let stepUps = 0;
  t.after(configureStepUp(async () => {
    stepUps += 1;
    throw new DOMException("cancelled", "NotAllowedError");
  }));
  t.mock.method(globalThis, "fetch", async () => stepUpRequired());
  await assert.rejects(
    apiData("/api/v1/me/passkeys/registration-options", { method: "POST", body: {} }),
    (error) => error instanceof ApiError && error.code === "STEP_UP_REQUIRED",
  );
  assert.equal(stepUps, 1);
  await assert.rejects(
    apiData("/api/v1/auth/step-up/options", { method: "POST", body: {} }),
    (error) => error instanceof ApiError && error.code === "STEP_UP_REQUIRED",
  );
  assert.equal(stepUps, 1);
  assert.equal(errorMessage(new ApiError(403, "STEP_UP_REQUIRED", "x")), "보안을 위해 패스키로 다시 인증해주세요");
});

test("an idempotent step-up sends the same encoded bytes and reads the current CSRF cookie", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const browser = { cookie: "tradex_csrf=first" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: browser });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  t.after(clearIdempotencyKeys);
  t.after(configureStepUp(async () => { browser.cookie = "tradex_csrf=second"; }));
  const bodies: unknown[] = [];
  const tokens: string[] = [];
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    const headers = options.headers as Record<string, string>;
    bodies.push(options.body);
    tokens.push(headers["X-CSRF-Token"]);
    keys.push(headers["Idempotency-Key"]);
    return bodies.length === 1 ? stepUpRequired() : Response.json({ data: true });
  });
  let encodes = 0;
  await postIdempotentData("/api/v1/orders", { toJSON: () => ({ b: ++encodes, a: null }) });
  assert.equal(encodes, 1);
  assert.deepEqual(bodies, ['{"b":1,"a":null}', '{"b":1,"a":null}']);
  assert.deepEqual(tokens, ["first", "second"]);
  assert.ok(keys[0]);
  assert.equal(keys[0], keys[1]);
});

test("idempotent requests distinguish JSON null from an omitted body", async (t) => {
  const wire: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    wire.push([options.body, (options.headers as Record<string, string>)["Content-Type"]]);
    return Response.json({ data: true });
  });
  await Promise.all([undefined, null].map(body => postIdempotentData("/api/v1/example", body)));
  assert.deepEqual(wire, [[undefined, undefined], ["null", "application/json"]]);
});

test("a session change during step-up releases the caller without replaying the old mutation", async (t) => {
  t.after(clearIdempotencyKeys);
  t.after(configureStepUp(async () => { advanceSessionGeneration(); }));
  const fetch = t.mock.method(globalThis, "fetch", async () => stepUpRequired());
  await assert.rejects(postIdempotentData("/api/v1/orders", {}), { code: "STEP_UP_REQUIRED" });
  assert.equal(fetch.mock.callCount(), 1);
});
