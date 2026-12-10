import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import worker from "../marketplace-stable-entry.mjs";

/*
  Regression guard for GET /api/vendor/sales (vendor dashboard "Sales & Earnings").

  Root cause it locks down: marketplace-stable-entry dispatches marketplaceComplete
  before the vendor chain, and marketplaceComplete.handle() never returns null for an
  unmatched path — it delegates to the legacy worker, which answers 404. Any route that
  only exists in vendor-system-v2 therefore stayed unreachable. These tests fail if the
  explicit early dispatch is removed, or if anonymous callers ever get data back.
*/

function stubEnv(sqlLog) {
  const stmt = () => {
    const s = {
      bind: () => s,
      all: async () => ({ results: [], success: true, meta: {} }),
      run: async () => ({ success: true, meta: {} }),
      first: async () => null,
      raw: async () => [],
    };
    return s;
  };
  return {
    DB: {
      prepare: (sql) => { sqlLog.push(String(sql)); return stmt(); },
      exec: async (sql) => { sqlLog.push(String(sql)); return { count: 0, duration: 0 }; },
      batch: async (list) => { sqlLog.push("BATCH"); return (list || []).map(() => ({ success: true, results: [] })); },
    },
    ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
    ASSETS_BUCKET: { get: async () => null, put: async () => ({}) },
  };
}

async function call(pathname, init) {
  const sqlLog = [];
  const res = await worker.fetch(new Request("https://grabzone.tech" + pathname, init), stubEnv(sqlLog));
  const body = await res.text();
  return { status: res.status, body, sqlLog };
}

test("anonymous GET /api/vendor/sales reaches the v2 handler and is rejected", async () => {
  const r = await call("/api/vendor/sales");
  assert.notEqual(r.status, 404, "route must resolve (404 means the v2 handler is still shadowed)");
  assert.equal(r.status, 401);
  assert.match(r.body, /Unauthorized/);
});

test("anonymous GET /api/vendor/admin/payouts is rejected, not missing", async () => {
  const r = await call("/api/vendor/admin/payouts");
  assert.notEqual(r.status, 404);
  assert.equal(r.status, 401);
});

test("no protected row is read for an anonymous sales request", async () => {
  const r = await call("/api/vendor/sales");
  const reads = r.sqlLog.filter((s) => /^\s*select/i.test(s));
  assert.deepEqual(reads, [], "anonymous request must not run a SELECT");
});

test("unknown vendor routes still answer 404", async () => {
  const r = await call("/api/vendor/definitely-not-a-route");
  assert.equal(r.status, 404);
});

const entry = fs.readFileSync(path.resolve(import.meta.dirname, "..", "marketplace-stable-entry.mjs"), "utf8");

test("v2-only vendor routes are dispatched before marketplaceComplete", () => {
  const early = entry.indexOf("/^\\/api\\/vendor\\/sales$/");
  const complete = entry.indexOf("await marketplaceComplete.fetch");
  assert.ok(early > -1, "early dispatch for /api/vendor/sales is missing");
  assert.ok(complete > -1, "marketplaceComplete dispatch not found");
  assert.ok(early < complete, "early dispatch must run before marketplaceComplete swallows the path");
  assert.match(entry, /\^\\\/api\\\/vendor\\\/admin\\\/payouts\$/, "payouts must be in the early dispatch");
});

test("sales handler scopes money to the session vendor and reuses the shared predicate", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "..", "vendor-system-v2.mjs"), "utf8");
  const start = src.indexOf("async function sales(");
  assert.ok(start > -1, "sales() handler not found");
  const handler = src.slice(start, start + 2600);
  assert.match(handler, /vo\.vendor_id=\?/, "earnings must be filtered by the session vendor");
  assert.match(handler, /vendor\(req,e\)/, "handler must resolve the vendor from the session");
  assert.match(handler, /VO_EARNED/, "handler must reuse the shared earned predicate");
  assert.doesNotMatch(handler, /searchParams\.get\(['"]vendor_id/, "vendor_id must never come from the query string");
});

test("payouts handler is admin gated", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "..", "vendor-system-v2.mjs"), "utf8");
  const i = src.indexOf("if(p==='/api/vendor/admin/payouts')");
  assert.ok(i > -1, "payouts route not found");
  const block = src.slice(i, i + 400);
  assert.match(block, /await admin\(req,e\)/, "payouts must require admin");
  assert.match(block, /VO_EARNED/, "payouts must reuse the shared earned predicate");
});
