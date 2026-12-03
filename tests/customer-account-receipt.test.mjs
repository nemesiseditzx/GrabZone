import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const accountJs = readFileSync(new URL('../customer-account.js', import.meta.url), 'utf8');
const accountHtml = readFileSync(new URL('../customer-account.html', import.meta.url), 'utf8');
const trackingJs = readFileSync(new URL('../track-order.js', import.meta.url), 'utf8');

test('every customer order exposes receipt and tracking uses the recognized query parameter', () => {
  assert.match(accountJs, /data-receipt=/);
  assert.match(accountJs, /data-order=/);
  assert.match(accountJs, /track-order\.html\?tracking=/);
  assert.doesNotMatch(accountJs, /track-order\.html\?trackingId=/);
  assert.match(trackingJs, /params\.get\('tracking'\)/);
  assert.match(trackingJs, /requestSubmit\(\)/);
});

test('redemption opens the voucher modal immediately before any wallet refresh', () => {
  const modalIndex = accountJs.indexOf("showAccountModal('GrabPoints redeemed successfully'");
  const refreshIndex = accountJs.indexOf("rewards=await api('/api/customer/account/rewards')", modalIndex);
  assert.ok(modalIndex >= 0, 'successful redemption should show a voucher modal');
  assert.ok(refreshIndex > modalIndex, 'modal must open before follow-up refresh requests');
  assert.match(accountJs, /copyLabel:'Copy voucher code'/);
  assert.match(accountJs, /navigator\.clipboard\.writeText\(value\)/);
  assert.match(accountJs, /raw\?\.voucher_code|raw\?\.data\?\.voucher_code/);
});

test('receipt opens the same tracking-page invoice when tracking is available', () => {
  assert.match(accountJs, /async function openReceipt\(orderId\)/);
  assert.match(accountJs, /\/api\/customer\/account\/orders\//);
  assert.match(accountJs, /track-order\.html\?tracking=.*invoice=1/);
  assert.match(accountJs, /data-modal-print/);
  assert.match(accountJs, /window\.print\(\)/);
  assert.match(accountJs, /Delivery address/);
  assert.match(accountJs, /variation_sku/);
});

test('account receipt popup is responsive, accessible, and print-focused', () => {
  assert.match(accountJs, /role="dialog"/);
  assert.match(accountJs, /aria-modal="true"/);
  assert.match(accountHtml, /gz-ac-modal-panel/);
  assert.match(accountHtml, /@media\(max-width:560px\)[\s\S]*?\.gz-ac-modal-panel/);
  assert.match(accountHtml, /@media print[\s\S]*?gz-ac-receipt/);
});


test('voucher list is compact initially and supports View all / Show fewer', () => {
  assert.match(accountJs, /vouchers\.slice\(0,5\)/);
  assert.match(accountJs, /data-vouchers-toggle/);
  assert.match(accountJs, /View all '\+vouchers\.length\+' vouchers/);
  assert.match(accountJs, /vouchersExpanded=!vouchersExpanded/);
});
