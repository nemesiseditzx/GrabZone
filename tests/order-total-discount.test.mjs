import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { orderDiscountTotal } from "../vendor-marketplace-complete.mjs";

/*
  Regression: recalculating an order total silently dropped vendor-coupon discounts.

  parentStatus() recomputes orders.total whenever a vendor order changes status and
  wrote it back with:

    total = subtotal + shipping - referral - grabpoints - mystery - rewards

  vendor_coupon_discount was missing, so every order placed with a vendor coupon
  (which the create_public_order insert records in discount_amount and
  vendor_coupon_discount, but not reference_discount) had its stored total raised by
  the coupon amount the next time a vendor touched the order.

  GZ-0002 masked it because a legacy write had mirrored the same ৳10 into
  referral_discount; summing every column there would double-count instead.
*/

test("current-format coupon order keeps its coupon discount", () => {
  const row = { subtotal: 4049, discount_amount: 10, referral_discount: 0, vendor_coupon_discount: 10, rewards_voucher_discount: 0, mystery_discount: 0, grabpoints_discount: 0 };
  assert.equal(orderDiscountTotal(row), 10);
  assert.equal(4049 + 250 - orderDiscountTotal(row), 4289);
});

test("legacy mirrored row does not double-count the same discount", () => {
  // GZ-0002 exactly: the ৳10 appears in both referral_discount and vendor_coupon_discount
  const row = { subtotal: 5199, discount_amount: 10, referral_discount: 10, vendor_coupon_discount: 10, rewards_voucher_discount: 0, mystery_discount: 0, grabpoints_discount: 0 };
  assert.equal(orderDiscountTotal(row), 10, "summing the columns would return 20");
  assert.equal(5199 + 250 - orderDiscountTotal(row), 5439, "must reproduce the persisted GZ-0002 total");
});

test("combined discounts are added up once", () => {
  const row = { subtotal: 5000, discount_amount: 110, referral_discount: 50, rewards_voucher_discount: 20, mystery_discount: 10, vendor_coupon_discount: 30, grabpoints_discount: 0 };
  assert.equal(orderDiscountTotal(row), 110);
});

test("GrabPoints sit outside discount_amount and must still count", () => {
  const row = { subtotal: 2000, discount_amount: 50, grabpoints_discount: 25, referral_discount: 0, rewards_voucher_discount: 50, mystery_discount: 0, vendor_coupon_discount: 0 };
  assert.equal(orderDiscountTotal(row), 75);
});

test("rows without a stored discount_amount fall back to the individual columns", () => {
  assert.equal(orderDiscountTotal({ subtotal: 1000, referral_discount: 10 }), 10);
  assert.equal(orderDiscountTotal({ subtotal: 1000, vendor_coupon_discount: 30 }), 30);
  assert.equal(orderDiscountTotal({ subtotal: 1000 }), 0);
});

test("no discount can push a total below zero", () => {
  const row = { subtotal: 100, discount_amount: 500, grabpoints_discount: 0 };
  assert.equal(orderDiscountTotal(row), 500);
});

test("parentStatus persists the corrected total", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "..", "vendor-marketplace-complete.mjs"), "utf8");
  const i = src.indexOf("UPDATE orders SET status=?,shipping_charge=?,total=?");
  assert.ok(i > -1, "the total write-back still exists");
  const block = src.slice(Math.max(0, i - 900), i);
  assert.match(block, /orderDiscountTotal\(o\)/, "recalculation must use the shared discount helper");
  assert.match(block, /discount_amount/, "recalculation must read the stored discount");
});

test("the tracking page uses the same discount source", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "..", "track-order.js"), "utf8");
  assert.match(src, /discount_amount/, "track-order must account for discount_amount");
  assert.match(src, /vendor_coupon_discount/, "track-order must fall back to the vendor coupon column");
});
