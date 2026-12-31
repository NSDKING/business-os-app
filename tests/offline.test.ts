// Offline read cache and action queue tests. Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { offlineFetch, readActions } from "../lib/offline";

const BASE = "https://demo.supabase.co/rest/v1/rpc";

function stubGlobal(key: string, value: unknown): () => void {
  const prev = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  return () => {
    if (prev) Object.defineProperty(globalThis, key, prev);
    else Reflect.deleteProperty(globalThis, key);
  };
}

function makeEnv(initialOnline = true) {
  let online = initialOnline;
  const stores = new Map<string, Map<string, Response>>();
  const ls = new Map<string, string>();
  const calls: { url: string; method: string; body: string | null; signal?: AbortSignal | null }[] = [];
  let handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = async () => {
    throw new TypeError("unexpected network call");
  };

  const cachesMock = {
    open: async (name: string) => {
      const bucket = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, bucket);
      return {
        put: async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === "string" ? req : req instanceof URL ? req.href : req.url;
          bucket.set(key, res.clone());
        },
        match: async (req: RequestInfo | URL) => {
          const key = typeof req === "string" ? req : req instanceof URL ? req.href : req.url;
          return bucket.get(key)?.clone();
        },
      };
    },
    delete: async (name: string) => stores.delete(name),
  } as unknown as CacheStorage;

  const storageMock = {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => { ls.set(k, v); },
    removeItem: (k: string) => { ls.delete(k); },
    clear: () => { ls.clear(); },
    key: (i: number) => [...ls.keys()][i] ?? null,
    get length() { return ls.size; },
  } satisfies Storage;

  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (typeof input !== "string" && !(input instanceof URL) ? input.method : "GET")).toUpperCase();
    const body = typeof init?.body === "string" ? init.body : null;
    calls.push({ url, method, body, signal: init?.signal });
    return handler(input, init);
  };

  const restores = [
    stubGlobal("caches", cachesMock),
    stubGlobal("localStorage", storageMock),
    stubGlobal("navigator", { get onLine() { return online; } }),
    stubGlobal("fetch", fetchMock),
  ];

  return {
    stores,
    ls,
    calls,
    setOnline(v: boolean) { online = v; },
    setFetch(fn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) { handler = fn; },
    restore() { for (const r of [...restores].reverse()) r(); },
  };
}

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

test("chat_list POST RPC is cached online, served offline, and never queued as an action", async () => {
  const env = makeEnv(true);
  try {
    const groups = [{ channel_id: "ch-1", kind: "group", name: "Usine", unread: 2 }];
    const body = JSON.stringify({ p_business: "biz-1" });
    env.setFetch(async () => jsonRes(groups));

    const onlineRes = await offlineFetch(`${BASE}/chat_list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.equal(onlineRes.status, 200);
    assert.deepEqual(await onlineRes.json(), groups);
    assert.equal(env.calls.length, 1);
    assert.equal(env.calls[0].method, "POST");
    assert.equal(env.calls[0].body, body);
    assert.ok(env.calls[0].signal instanceof AbortSignal);
    assert.equal(env.stores.get("bos-read-v1")?.size, 1);
    assert.deepEqual(readActions(), []);

    // Offline (airplane mode): serves cached groups without hitting network or queuing an action.
    env.setOnline(false);
    env.setFetch(async () => { throw new Error("should not call network when offline"); });
    const offlineRes = await offlineFetch(`${BASE}/chat_list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.equal(offlineRes.status, 200);
    assert.deepEqual(await offlineRes.json(), groups);
    assert.equal(env.calls.length, 1);
    assert.deepEqual(readActions(), []);

    // Network failure while navigator.onLine is still true: falls back to cache, never queues.
    env.setOnline(true);
    env.setFetch(async () => { throw new TypeError("fetch failed"); });
    const fallbackRes = await offlineFetch(`${BASE}/chat_list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.equal(fallbackRes.status, 200);
    assert.deepEqual(await fallbackRes.json(), groups);
    assert.deepEqual(readActions(), []);
  } finally {
    env.restore();
  }
});

test("site_cash POST RPC is cached online, served offline, and never queued as an action", async () => {
  const env = makeEnv(true);
  try {
    const cash = {
      accounts: [{ id: "acc-1", name: "Caisse Usine", balance: 125000, started: true }],
      came: 200000,
      went: 75000,
      entries: [],
      staff: [],
    };
    const body = JSON.stringify({ p_business: "biz-1" });
    env.setFetch(async () => jsonRes(cash));

    const onlineRes = await offlineFetch(`${BASE}/site_cash`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.equal(onlineRes.status, 200);
    assert.deepEqual(await onlineRes.json(), cash);
    assert.equal(env.stores.get("bos-read-v1")?.size, 1);
    assert.deepEqual(readActions(), []);

    // Repeated offline reads both return fresh clones of the cached caisse.
    env.setOnline(false);
    const offline1 = await offlineFetch(`${BASE}/site_cash`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    const offline2 = await offlineFetch(`${BASE}/site_cash`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.deepEqual(await offline1.json(), cash);
    assert.deepEqual(await offline2.json(), cash);
    assert.deepEqual(readActions(), []);
  } finally {
    env.restore();
  }
});

test("uncached chat_list and site_cash reject offline and never enqueue fake actions in bos.actions.v1", async () => {
  const env = makeEnv(false);
  try {
    await assert.rejects(
      () => offlineFetch(`${BASE}/chat_list`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_business: "biz-1" }) }),
      TypeError
    );
    await assert.rejects(
      () => offlineFetch(`${BASE}/site_cash`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_business: "biz-1" }) }),
      TypeError
    );
    assert.deepEqual(readActions(), []);
    assert.equal(env.ls.get("bos.actions.v1"), undefined);
  } finally {
    env.restore();
  }
});

test("cache keys isolate chat_list per business and write RPCs still queue offline", async () => {
  const env = makeEnv(true);
  try {
    const g1 = [{ channel_id: "ch-1", kind: "group", name: "Usine A", unread: 0 }];
    const g2 = [{ channel_id: "ch-2", kind: "group", name: "Usine B", unread: 0 }];
    env.setFetch(async (_input, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { p_business?: string };
      return jsonRes(parsed.p_business === "biz-1" ? g1 : g2);
    });

    await offlineFetch(`${BASE}/chat_list`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_business: "biz-1" }) });
    await offlineFetch(`${BASE}/chat_list`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_business: "biz-2" }) });

    env.setOnline(false);
    const r1 = await offlineFetch(`${BASE}/chat_list`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_business: "biz-1" }) });
    const r2 = await offlineFetch(`${BASE}/chat_list`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_business: "biz-2" }) });
    assert.deepEqual(await r1.json(), g1);
    assert.deepEqual(await r2.json(), g2);

    // Real write RPC is still queued offline in bos.actions.v1 without the auth header.
    const writeRes = await offlineFetch(`${BASE}/record_receipt`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer secret-token" },
      body: JSON.stringify({ p_business: "biz-1", p_amount: 5000 }),
    });
    assert.equal(writeRes.status, 204);
    const actions = readActions();
    assert.equal(actions.length, 1);
    assert.equal(actions[0].name, "record_receipt");
    assert.equal(actions[0].headers.some(([k]) => k.toLowerCase() === "authorization"), false);
  } finally {
    env.restore();
  }
});
