import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const runtime = read('../grabzone-fun-content.js');
const worker = read('../marketplace-stable-entry.mjs');
const adminHtml = read('../admin.html');
const adminJs = read('../admin.js');
const checkoutHtml = read('../checkout.html');
const checkoutJs = read('../checkout.js');

test('site-wide content runtime includes all major GrabZone feature areas', () => {
  for (const key of [
    'Your cart is empty.', 'No orders yet.', 'No reviews yet.',
    'Insufficient GrabPoints',
    'Mystery Box', 'Open Mystery Box', 'Vendor approved',
    'No products listed yet', 'Low stock', 'Settings saved',
    'Network error', 'Page not found', 'Access denied'
  ]) assert.ok(runtime.includes(JSON.stringify(key)), 'missing message key: ' + key);
  assert.match(runtime, /window\.GZ_SITE_FUN_DEFAULTS\s*=\s*defaults/);
  assert.match(runtime, /data\.siteContent/);
  assert.match(checkoutJs, /d\.siteContent\?\.enabled===false/);
});

test('Cloudflare Worker injects runtime and exposes only saved site-copy fields', () => {
  assert.match(worker, /const FUN_CONTENT=/);
  assert.match(worker, /data-grabzone-fun-content/);
  assert.match(worker, /if\(!b\.includes\('data-grabzone-fun-content'\)\)s\.push\(FUN_CONTENT\)/);
  assert.match(worker, /p==='\/api\/marketplace\/fun-config'&&req\.method==='GET'/);
  assert.match(worker, /GZ_SITE_FUN_CONTENT/);
  assert.match(worker, /return json\(\{config,siteContent\}\)/);
  assert.match(worker, /savedSite\.messages&&typeof savedSite\.messages==='object'&&!Array\.isArray/);
});

test('admin Fun Studio can edit, disable, save and restore all site copy', () => {
  assert.match(adminHtml, /id="gzSiteFunEnabled"/);
  assert.match(adminHtml, /id="gzSiteFunMessages"/);
  assert.match(adminJs, /gzSaveSiteFunSettings/);
  assert.match(adminJs, /gzResetSiteFunSettings/);
  assert.match(adminJs, /GZ_SITE_FUN_CONTENT/);
  assert.match(adminJs, /gzSaveSiteConfig\(GZ_SITE_FUN_MARK/);
});

test('final approved checkout copy is consistent across admin, checkout and Worker defaults', () => {
  const approved = [
    'অর্ডার দিচ্ছি, কথা দিচ্ছি! 😎',
    'পণ্য নেব, টাকা দেব—ডেলিভারি ভাইকে হাসিমুখে বিদায় দেব! 💸',
    'অর্ডার কনফার্ম! 🎉 এবার ফোনটা কাছে রাখুন—আপনার parcel আসছে! 📦'
  ];
  for (const text of approved) {
    assert.ok(adminJs.includes(text), 'admin missing: ' + text);
    assert.ok(checkoutJs.includes(text), 'checkout.js missing: ' + text);
    assert.ok(worker.includes(text), 'Worker missing: ' + text);
  }
  assert.ok(checkoutHtml.includes(approved[0]));
  assert.ok(checkoutHtml.includes('Thank you for shopping with GrabZone!'));
});
