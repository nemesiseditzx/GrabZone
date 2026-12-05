import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const worker = read('../marketplace-stable-entry.mjs');
const adminHtml = read('../admin.html');
const adminJs = read('../admin.js');
const checkoutHtml = read('../checkout.html');
const checkoutJs = read('../checkout.js');

test('Fun Studio contains only the new checkout humor controls, not duplicate site-wide copy editing', () => {
  for (const id of ['gzFunnyEnabled','gzFunnyTitle','gzFunnyBody','gzFunnyHelper','gzFunnyPaymentLine','gzFunnySuccess']) {
    assert.match(adminHtml, new RegExp('id="' + id + '"'));
  }
  assert.doesNotMatch(adminHtml, /SITE-WIDE COPY|gzSiteFunEnabled|gzSiteFunMessages|gzSiteFunPreview/);
  assert.doesNotMatch(adminJs, /GZ_SITE_FUN_CONTENT|gzLoadSiteFunSettings|gzSaveSiteFunSettings|gzResetSiteFunSettings/);
  assert.match(adminJs, /gzSaveFunnySettings/);
  assert.match(adminJs, /gzLoadFunnySettings/);
});

test('Worker no longer injects a global text-replacement overlay', () => {
  assert.doesNotMatch(worker, /grabzone-fun-content\.js|data-grabzone-fun-content|FUN_CONTENT|siteContent/);
  assert.match(worker, /p==='\/api\/marketplace\/fun-config'&&req\.method==='GET'/);
  assert.match(worker, /return json\(\{config\}\)/);
});

test('checkout humor remains configurable and pledge validation follows its enabled state', () => {
  assert.match(worker, /GZ_CHECKOUT_HUMOR_CONFIG/);
  assert.match(checkoutJs, /fetch\('\/api\/marketplace\/fun-config'/);
  assert.match(checkoutJs, /gzFunnyConfig\.enabled!==false/);
  assert.match(checkoutJs, /check\.required=enabled/);
  assert.match(checkoutHtml, /id="gzFunnyPledgeCheck"/);
  assert.match(checkoutHtml, /id="gzFunnyPaymentLine"/);
  assert.match(checkoutHtml, /id="gzFunnySuccessMessage"/);
  const validateAt = checkoutJs.indexOf('function validate(d)');
  const confirmAt = checkoutJs.indexOf('async function submit(e)');
  assert.ok(validateAt >= 0 && confirmAt > validateAt);
  assert.match(checkoutJs.slice(validateAt, confirmAt), /gzFunnyPledgeCheck/);
});
