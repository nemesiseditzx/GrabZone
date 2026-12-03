import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const accountJs = readFileSync(new URL('../customer-account.js', import.meta.url), 'utf8');
const accountHtml = readFileSync(new URL('../customer-account.html', import.meta.url), 'utf8');
const trackingJs = readFileSync(new URL('../track-order.js', import.meta.url), 'utf8');

test('every customer order has receipt and tracking passes the tracking code in the recognized query parameter', () => {
  assert.match(accountJs, /data-receipt=/);
  assert.match(accountJs, /data-order=/);
  assert.match(accountJs, /track-order\.html\?tracking=/);
  assert.doesNotMatch(accountJs, /track-order\.html\?trackingId=/);
  assert.match(trackingJs, /params\.get\('tracking'\)/);
  assert.match(trackingJs, /requestSubmit\(\)/);
});

test('successful GrabPoints redemption opens a voucher modal with copy action', () => {
  assert.match(accountJs, /showAccountModal\('GrabPoints redeemed successfully'/);
  assert.match(accountJs, /result\.voucher_code/);
  assert.match(accountJs, /copyLabel:'Copy voucher code'/);
  assert.match(accountJs, /navigator\.clipboard\.writeText\(value\)/);
});

test('order receipt fetches authoritative order detail and supports print', () => {
  assert.match(accountJs, /async function openReceipt\(orderId\)/);
  assert.match(accountJs, /\/api\/customer\/account\/orders\//);
  assert.match(accountJs, /data-modal-print/);
  assert.match(accountJs, /window\.print\(\)/);
  assert.match(accountJs, /data-receipt/);
});

test('receipt popup is responsive, accessible, and print-focused', () => {
  assert.match(accountJs, /role="dialog"/);
  assert.match(accountJs, /aria-modal="true"/);
  assert.match(accountHtml, /gz-ac-modal-panel/);
  assert.match(accountHtml, /@media\(max-width:560px\)[\s\S]*?\.gz-ac-modal-panel/);
  assert.match(accountHtml, /@media print[\s\S]*?gz-ac-receipt/);
});
