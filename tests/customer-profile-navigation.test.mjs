import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../grabzone-customer-profile-nav.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../grabzone-customer-profile-nav.js', import.meta.url), 'utf8');
const account = readFileSync(new URL('../account.html', import.meta.url), 'utf8');
const store = readFileSync(new URL('../store.js', import.meta.url), 'utf8');

test('storefront account trigger replaces the old My Account navigation label', () => {
  assert.match(html, /id="gzHeaderProfile"/);
  assert.match(html, /href="\/account\?mode=sign-in"/);
  assert.doesNotMatch(html, /id="[^"]*MyAccount[^"]*"/);
});

test('mobile bottom navigation exposes Home, Shop, Cart and Profile', () => {
  const nav = html.match(/<nav id="gzMobileBottomNav"[\s\S]*?<\/nav>/)?.[0] || '';
  assert.ok(nav, 'mobile bottom navigation exists');
  for (const label of ['Home', 'Shop', 'Cart', 'Profile']) assert.match(nav, new RegExp(label));
  assert.match(nav, /href="#shop"/);
  assert.match(nav, /window\.GrabZoneCart\?\.open\?\./);
});

test('mobile dock is fixed, safe-area aware, and hides the runtime cart header button', () => {
  assert.match(css, /\.gz-mobile-bottom-nav\{position:fixed/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /#gzCartButton\{display:none!important\}/);
});

test('cart count sync watches the header container after cart.js replaces its button', () => {
  assert.match(js, /new MutationObserver\(syncCart\)\.observe\(cartHost/);
  assert.match(js, /if\(head&&head\.textContent!==String\(count\)\)/);
  assert.match(js, /data-gz-cart-count/);
});

test('profile menu links to all existing customer account sections', () => {
  for (const tab of ['overview', 'orders', 'grabpoints', 'addresses', 'profile']) {
    assert.match(js, new RegExp('/account\\?tab=' + tab));
  }
});


test('customer account dashboard collapses to a usable mobile layout', () => {
  assert.match(account, /@media\(max-width:760px\)[\s\S]*?\.gz-ac-dashboard\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(account, /\.gz-ac-sidebar\{display:flex;flex-wrap:nowrap;[\s\S]*?overflow-x:auto/);
  assert.match(account, /grid-template-columns:1fr;gap:8px/);
});


test('storefront exposes deterministic product sort options and applies them before pagination', () => {
  assert.match(html, /id="gzProductSort"/);
  for (const mode of ['relevance', 'price-low', 'price-high', 'name']) {
    assert.match(html, new RegExp('value="' + mode + '"'));
  }
  assert.match(store, /filtered\.sort\(\(a, b\) => Number\(a\.price \|\| 0\) - Number\(b\.price \|\| 0\)\)/);
  assert.match(store, /filtered\.sort\(\(a, b\) => Number\(b\.price \|\| 0\) - Number\(a\.price \|\| 0\)\)/);
  assert.match(store, /localeCompare\(String\(b\.name \|\| ""\)/);
});


test('product gallery supports accessible full-size image preview with keyboard close', () => {
  assert.match(store, /gz-product-lightbox/);
  assert.match(store, /aria-modal", "true"/);
  assert.match(store, /View larger product image/);
  assert.match(store, /event.key === "Escape"/);
  assert.match(store, /event.key === "Enter" \\|\\| event.key === " "/);
  assert.match(store, /mainImage.focus()/);
});


test('product detail layout adapts for mobile and tablet widths', () => {
  const productPage = readFileSync(new URL('../product.html', import.meta.url), 'utf8');
  const uiCss = readFileSync(new URL('../gz-ui.css', import.meta.url), 'utf8');
  assert.match(productPage, /data-page="product"/);
  assert.match(productPage, /id="pdp"/);
  assert.match(uiCss, /@media \(max-width: 900px\)[\s\S]*?\.pdp \{ grid-template-columns: 1fr; \}/);
});

test('product gallery exposes thumbnail labels and selected state to assistive technology', () => {
  assert.match(store, /Show product image/);
  assert.match(store, /aria-current", index === 0 \? "true" : "false"/);
  assert.match(store, /thumb\.setAttribute\("aria-current", i === index \? "true" : "false"\)/);
});


test('mobile header keeps logo, search, profile and menu inside a two-row grid', () => {
  assert.match(css, /grid-template-areas:"brand actions menu" "search search search"/);
  assert.match(css, /#gzHeaderSearch #search\{display:block!important;width:100%!important/);
  assert.match(css, /\.header>\.mobile-menu-btn\{grid-area:menu!important/);
});

test('mobile profile opens an embedded account panel without leaving the storefront', () => {
  assert.match(js, /gzMobileProfilePanel/);
  assert.match(js, /\/account\?tab=overview&embedded=1/);
  assert.match(js, /openProfilePanel\(\)/);
  assert.match(js, /closeProfilePanel\(\)/);
  assert.match(account, /gz-account-embedded/);
});

test('standalone customer account retains fixed Home Shop Cart Profile dock', () => {
  const dock = account.match(/<nav class="gz-account-mobile-dock"[\s\S]*?<\/nav>/)?.[0] || '';
  assert.ok(dock, 'account mobile dock exists');
  for (const label of ['Home', 'Shop', 'Cart', 'Profile']) assert.match(dock, new RegExp(label));
  assert.match(dock, /href="\/\?openCart=1"/);
  assert.match(css, /\.gz-account-mobile-dock\{position:fixed!important/);
});

test('customer D1 client uses a single bounded read request', () => {
  const client = readFileSync(new URL('../d1-client.js', import.meta.url), 'utf8');
  assert.match(client, /gzRetryableRead/);
  assert.match(client, /retryable\?15000:20000/);
  assert.doesNotMatch(client, /const max=retryable\?2:1/);
  assert.doesNotMatch(client, /\[408,425,429,500,502,503,504\]/);
});

test('storefront catalogue uses marketplace API first and bounded legacy fallback without duplicate loads', () => {
  assert.match(store, /let productLoadPromise = null/);
  assert.match(store, /if \(productLoadPromise\) return productLoadPromise/);
  assert.match(store, /\/api\/marketplace\/products\?limit=500/);
  assert.match(store, /Marketplace catalogue unavailable; trying the legacy public catalogue/);
  assert.match(store, /for \(let i = 0; i < 20 && !sb; i\+\+\)/);
  assert.ok(store.includes("const settingsPromise = sb ? loadSettings()"));
  assert.doesNotMatch(store, /if \(!sb\) \{[\s\S]{0,220}return;[\s\S]{0,100}await loadProducts\(\)/);
});

test('embedded customer account uses a single compact mobile header and paired English/Bengali fonts', () => {
  assert.ok(!account.includes('">\\n<script>'), 'no escaped newline should leak into rendered page');
  assert.match(account, /Plus\+Jakarta\+Sans/);
  assert.match(account, /Noto\+Sans\+Bengali/);
  assert.match(account, /gz-account-embedded \.gz-ac-header,[\s\S]*?display:none!important/);
  assert.match(account, /gz-account-embedded \.gz-ac-title\{font-size:clamp\(25px/);
  assert.match(account, /gz-account-embedded \.gz-ac-benefits\{grid-template-columns:repeat\(2/);
});
