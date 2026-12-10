import test from "node:test";
import assert from "node:assert/strict";
import worker from "../marketplace-stable-entry.mjs";

/*
  Security layer regression: baseline headers on every response, http -> https on the
  production hosts, and a fixed-window rate limit on the two password endpoints.

  The audit that motivated this found no security headers at all, plain HTTP serving
  the whole storefront, and unlimited login attempts.
*/

function plainEnv() {
  const stmt = () => ({
    bind: () => stmt(),
    all: async () => ({ results: [], success: true }),
    run: async () => ({ success: true, meta: { changes: 0 } }),
    first: async () => null,
    raw: async () => [],
  });
  return {
    DB: { prepare: () => stmt(), exec: async () => ({ count: 0 }), batch: async () => [] },
    ASSETS: { fetch: async () => new Response("nf", { status: 404 }) },
    ASSETS_BUCKET: { get: async () => null, put: async () => ({}) },
  };
}

async function get(path, env, init) {
  const res = await worker.fetch(new Request(path, init), env || plainEnv());
  await res.text();
  return res;
}

test("every response carries the baseline security headers", async () => {
  const res = await get("https://grabzone.tech/");
  const h = res.headers;
  assert.match(h.get("strict-transport-security") || "", /max-age=\d+/);
  assert.equal(h.get("x-content-type-options"), "nosniff");
  assert.equal(h.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(h.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.match(h.get("permissions-policy") || "", /camera=\(\)/);
  const csp = h.get("content-security-policy") || "";
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'self'/);
});

test("API responses are hardened too", async () => {
  const res = await get("https://grabzone.tech/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("plain HTTP on the production host redirects to HTTPS", async () => {
  const res = await get("http://grabzone.tech/checkout");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://grabzone.tech/checkout");
});

test("www over HTTP redirects to HTTPS www", async () => {
  const res = await get("http://www.grabzone.tech/policies");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://www.grabzone.tech/policies");
});

test("HTTPS is not redirected", async () => {
  const res = await get("https://grabzone.tech/");
  assert.notEqual(res.status, 301);
});

/* ---------------- rate limit ---------------- */

function rateEnv(store) {
  const env = plainEnv();
  env.DB.prepare = (sql) => {
    const st = {
      args: [],
      bind(...a) { st.args = a; return st; },
      all: async () => ({ results: [], success: true }),
      first: async () => {
        if (/SELECT window_start,count FROM api_rate_limits/.test(sql)) return store.get(st.args[0]) || null;
        return null;
      },
      run: async () => {
        if (/INSERT INTO api_rate_limits/.test(sql)) {
          const [k, ws, c] = st.args;
          store.set(k, { window_start: ws, count: c });
        }
        return { success: true, meta: { changes: 1 } };
      },
    };
    return st;
  };
  return env;
}

test("the eleventh login attempt in a minute is rejected with 429", async () => {
  const store = new Map();
  const env = rateEnv(store);
  const codes = [];
  for (let i = 0; i < 11; i++) {
    const res = await worker.fetch(
      new Request("https://grabzone.tech/api/admin-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7" },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong" }),
      }),
      env
    );
    await res.text();
    codes.push(res.status);
  }
  assert.deepEqual(codes.slice(0, 10).every((c) => c !== 429), true, "first ten attempts must reach the handler");
  assert.equal(codes[10], 429, "eleventh attempt must be limited");
});

test("the limiter is per-path and per-IP", async () => {
  const store = new Map();
  const env = rateEnv(store);
  const hit = (path, ip) =>
    worker.fetch(
      new Request("https://grabzone.tech" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
        body: "{}",
      }),
      env
    ).then((r) => r.status);

  for (let i = 0; i < 11; i++) await hit("/api/vendor-auth", "198.51.100.9");
  assert.equal(await hit("/api/vendor-auth", "198.51.100.9"), 429, "same ip+path is limited");
  assert.notEqual(await hit("/api/vendor-auth", "198.51.100.10"), 429, "another ip is unaffected");
  assert.notEqual(await hit("/api/admin-auth", "198.51.100.9"), 429, "another endpoint is unaffected");
});

test("GET and OPTIONS are never rate limited", async () => {
  const store = new Map();
  const env = rateEnv(store);
  for (let i = 0; i < 15; i++) {
    const r1 = await worker.fetch(new Request("https://grabzone.tech/api/admin-auth"), env);
    await r1.text();
    assert.notEqual(r1.status, 429);
  }
  const pre = await worker.fetch(
    new Request("https://grabzone.tech/api/admin-auth", { method: "OPTIONS", headers: { Origin: "https://grabzone.tech" } }),
    env
  );
  assert.notEqual(pre.status, 429);
});
