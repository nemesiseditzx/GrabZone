import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../checkout.js', import.meta.url), 'utf8');

test('checkout idempotency key is reused only for an identical payload', () => {
  assert.match(source, /function checkoutRequestId\(payload\)/);
  assert.match(source, /saved\?\.fingerprint!==fingerprint/);
  assert.match(source, /payload\.idempotency_key=checkoutRequestId\(payload\)/);
});

test('order confirmation preview includes the vendor coupon discount', () => {
  assert.match(
    source,
    /const total=Math\.max\(0,subtotal\(\)\+shipping-Number\(referralState\.discount\|\|0\)-Number\(vendorCouponState\.discount\|\|0\)-Number\(rewardsVoucherState\.discount\|\|0\)/,
  );
});

test('checkout requires the customer order pledge before showing the final confirmation', () => {
  const html = fs.readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
  assert.match(html, /id="checkoutOrderPledge"[^>]*type="checkbox"[^>]*required/);
  assert.ok(html.indexOf('id="checkoutOrderPledge"') < html.indexOf('id="placeOrderBtn"'));
  assert.match(source, /if\(!\$\('checkoutOrderPledge'\)\?\.checked\)/);
});
