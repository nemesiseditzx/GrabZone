import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import worker from "../marketplace-stable-entry.mjs";

/*
  Regression guard for the vendor coupon routes.

  Same root cause as /api/vendor/sales: marketplace-stable-entry dispatches
  marketplaceComplete before the vendor chain, and that module answers 404 for any
  path it does not own, so the vendor-system-v2 coupon routes were unreachable.
  checkout.js calls /api/vendor/coupons/validate on every coupon entry, so this
  broke customer checkout as well as the vendor coupon panel.

  These tests drive the real worker entry with a stub D1 and assert the behaviour
  the frontend depends on: management needs a vendor session and is vendor-scoped,
  public validation stays public but still enforces status / expiry / usage / minimum.
*/

const VENDOR = "vendor_grabzone";
const OTHER = "105ef674-50f4-464d-8505-492b12d84e61";

let couponRow = null; // what the stub returns for the validate lookup

function makeEnv(log) {
  const mk = (sql, args) => ({
    bind: (...a) => mk(sql, a),
    all: async () => {
      log.push({ sql: String(sql), args });
      const s = String(sql);
      if (/FROM\s+vendor_sessions/i.test(s)) {
        return { results: [{ id: "vu_1", vendor_id: VENDOR, email: "a@x.test", role: "vendor_admin", slug: "grabzone", brand_name: "GRABZONE", vendor_status: "Active" }], success: true };
      }
      if (/vendor_coupons\s+c\s+JOIN\s+vendors/i.test(s)) {
        const [code, vendorId] = args || [];
        const ok = couponRow && String(couponRow.code).toUpperCase() === String(code).toUpperCase() && String(vendorId) === VENDOR;
        return { results: ok ? [{ ...couponRow, vendor_status: couponRow.vendor_status || "Active" }] : [], success: true };
      }
      if (/FROM\s+vendor_coupons/i.test(s) && /ORDER BY created_at/i.test(s)) {
        return { results: [], success: true };
      }
      return { results: [], success: true }; // ownership lookups (WHERE id=? AND vendor_id=?) -> not found
    },
    run: async () => { log.push({ sql: String(sql), args }); return { success: true }; },
    first: async () => null,
    raw: async () => [],
  });
  return {
    DB: { prepare: (sql) => mk(sql, []), exec: async () => ({ count: 0 }), batch: async () => [] },
    ASSETS: { fetch: async () => new Response("nf", { status: 404 }) },
    ASSETS_BUCKET: { get: async () => null, put: async () => ({}) },
  };
}

async function call(pathname, init = {}) {
  const log = [];
  const res = await worker.fetch(new Request("https://grabzone.tech" + pathname, init), makeEnv(log));
  const body = await res.text();
  let json = null;
  try { json = JSON.parse(body); } catch { /* non-JSON */ }
  return { status: res.status, body, json, log };
}

// ---------- management endpoints need a vendor session ----------
for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
  test(`anonymous ${method} /api/vendor/coupons -> 401`, async () => {
    const r = await call("/api/vendor/coupons", { method, body: method === "GET" ? undefined : "{}" });
    assert.notEqual(r.status, 404, "route must resolve (404 means it is still shadowed)");
    assert.equal(r.status, 401);
  });
}

test("vendor session GET /api/vendor/coupons returns its own coupon list", async () => {
  const r = await call("/api/vendor/coupons", { method: "GET", headers: { Cookie: "gz_vendor_session=t" } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.coupons, []);
});

test("management queries are scoped to the session vendor", async () => {
  const r = await call("/api/vendor/coupons", { method: "GET", headers: { Cookie: "gz_vendor_session=t" } });
  const reads = r.log.filter((e) => /FROM\s+vendor_coupons/i.test(e.sql));
  assert.ok(reads.length > 0, "expected a coupon query");
  assert.ok(reads.every((e) => (e.args || []).includes(VENDOR)), "every coupon read must bind the session vendor");
});

test("PATCH and DELETE refuse another vendor's coupon (ownership)", async () => {
  for (const method of ["PATCH", "DELETE"]) {
    const r = await call("/api/vendor/coupons", {
      method,
      headers: { Cookie: "gz_vendor_session=t", "Content-Type": "application/json" },
      body: JSON.stringify({ id: "someone-elses-coupon" }),
    });
    assert.equal(r.status, 404, `${method} must not touch a coupon the vendor does not own`);
  }
});

// ---------- public validation stays public but keeps its rules ----------
test("GET /api/vendor/coupons/validate is public and rejects missing params", async () => {
  const r = await call("/api/vendor/coupons/validate");
  assert.equal(r.status, 400);
  assert.equal(r.json.valid, false);
});

test("validate returns a fixed discount for an active coupon", async () => {
  couponRow = { code: "TEST10", discount_type: "fixed", discount_value: 10, min_order_amount: 0, max_discount_amount: null, usage_limit: null, used_count: 0, starts_at: null, expires_at: null, active: 1 };
  const r = await call(`/api/vendor/coupons/validate?code=TEST10&vendor_id=${VENDOR}&subtotal=1000`);
  assert.equal(r.status, 200);
  assert.equal(r.json.valid, true);
  assert.equal(r.json.discount, 10);
  assert.equal(r.json.code, "TEST10");
});

test("validate computes a percentage discount", async () => {
  couponRow = { code: "PCT10", discount_type: "percentage", discount_value: 10, min_order_amount: 0, max_discount_amount: null, usage_limit: null, used_count: 0, starts_at: null, expires_at: null, active: 1 };
  const r = await call(`/api/vendor/coupons/validate?code=PCT10&vendor_id=${VENDOR}&subtotal=1000`);
  assert.equal(r.json.discount, 100);
});

test("validate rejects an expired coupon", async () => {
  couponRow = { code: "OLD", discount_type: "fixed", discount_value: 10, min_order_amount: 0, max_discount_amount: null, usage_limit: null, used_count: 0, starts_at: null, expires_at: "2020-01-01T00:00:00Z", active: 1 };
  const r = await call(`/api/vendor/coupons/validate?code=OLD&vendor_id=${VENDOR}&subtotal=1000`);
  assert.equal(r.json.valid, false);
  assert.match(r.json.message, /expired/i);
});

test("validate rejects a coupon past its usage limit", async () => {
  couponRow = { code: "MAXED", discount_type: "fixed", discount_value: 10, min_order_amount: 0, max_discount_amount: null, usage_limit: 1, used_count: 1, starts_at: null, expires_at: null, active: 1 };
  const r = await call(`/api/vendor/coupons/validate?code=MAXED&vendor_id=${VENDOR}&subtotal=1000`);
  assert.equal(r.json.valid, false);
  assert.match(r.json.message, /usage limit/i);
});

test("validate enforces the minimum subtotal", async () => {
  couponRow = { code: "MIN2000", discount_type: "fixed", discount_value: 10, min_order_amount: 2000, max_discount_amount: null, usage_limit: null, used_count: 0, starts_at: null, expires_at: null, active: 1 };
  const r = await call(`/api/vendor/coupons/validate?code=MIN2000&vendor_id=${VENDOR}&subtotal=1000`);
  assert.equal(r.json.valid, false);
  assert.match(r.json.message, /Minimum order/i);
});

test("validate refuses a coupon from another vendor", async () => {
  couponRow = { code: "TEST10", discount_type: "fixed", discount_value: 10, min_order_amount: 0, max_discount_amount: null, usage_limit: null, used_count: 0, starts_at: null, expires_at: null, active: 1 };
  const r = await call(`/api/vendor/coupons/validate?code=TEST10&vendor_id=${OTHER}&subtotal=1000`);
  assert.equal(r.json.valid, false);
  assert.equal(r.json.discount, 0);
});

// ---------- the route must stay ahead of marketplaceComplete ----------
test("coupon routes dispatch before marketplaceComplete", () => {
  const entry = fs.readFileSync(path.resolve(import.meta.dirname, "..", "marketplace-stable-entry.mjs"), "utf8");
  const early = entry.indexOf("coupons(?:\\/validate)?");
  const complete = entry.indexOf("await marketplaceComplete.fetch");
  assert.ok(early > -1, "coupon early dispatch missing");
  assert.ok(early < complete, "coupon dispatch must run before marketplaceComplete swallows the path");
});
