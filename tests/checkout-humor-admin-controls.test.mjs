import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const worker = read('../marketplace-stable-entry.mjs');
const adminHtml = read('../admin.html');
const adminJs = read('../admin.js');
const checkoutHtml = read('../checkout.html');
const checkoutJs = read('../checkout.js');

test('admin has a dedicated humor section with enabled toggle and editable text fields', () => {
  assert.match(adminHtml, /data-tab="funny"/);
  assert.match(adminHtml, /id="tab-funny"/);
  for (const id of ['gzFunnyEnabled','gzFunnyTitle','gzFunnyBody','gzFunnyHelper','gzFunnyPaymentLine','gzFunnySuccess']) {
    assert.match(adminHtml, new RegExp('id="' + id + '"'));
  }
  assert.match(adminJs, /GZ_CHECKOUT_HUMOR_CONFIG/);
  assert.match(adminJs, /gzSaveFunnySettings/);
  assert.match(adminJs, /gzLoadFunnySettings/);
  assert.match(adminJs, /gzSaveSiteConfig\(GZ_FUNNY_MARK,x\)/);
});

test('checkout reads public saved humor configuration and can turn it off', () => {
  assert.match(worker, /p==='\/api\/marketplace\/fun-config'&&req\.method==='GET'/);
  assert.match(worker, /GZ_CHECKOUT_HUMOR_CONFIG/);
  assert.match(checkoutJs, /fetch\('\/api\/marketplace\/fun-config'/);
  assert.match(checkoutJs, /gzFunnyConfig\.enabled!==false/);
  assert.match(checkoutJs, /check\.required=enabled/);
  assert.match(checkoutHtml, /id="gzFunnyPledgeCheck"/);
  assert.match(checkoutHtml, /id="gzFunnyPaymentLine"/);
  assert.match(checkoutHtml, /id="gzFunnySuccessMessage"/);
});

test('checkout pledge is validated before order confirmation', () => {
  const validateAt = checkoutJs.indexOf('function validate(d)');
  const confirmAt = checkoutJs.indexOf('async function submit(e)');
  assert.ok(validateAt >= 0 && confirmAt > validateAt);
  assert.match(checkoutJs.slice(validateAt, confirmAt), /gzFunnyPledgeCheck/);
});
