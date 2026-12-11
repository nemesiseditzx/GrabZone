import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/* Read as LF-normalised text: these assertions compare exact source snippets, and
   a Windows checkout materialises the same files with CRLF. */
const readText = async (path) =>
  (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const worker = await readText('../worker.mjs');
const marketplace = await readText('../vendor-marketplace-complete.mjs');
const client = await readText('../d1-client.js');
const store = await readText('../store.js');
const index = await readText('../index.html');

test('public storefront table reads bypass full schema bootstrap on cold isolates', () => {
  assert.ok(worker.includes('const publicTableRead=p.type==="table"&&String(p.action||"select")==="select"&&PUBLIC_TABLES.has'));
  assert.ok(worker.includes('if(!publicTableRead)await ensureSchema(env)'));
});

test('health endpoint checks a real D1 query, not only the binding object', () => {
  assert.ok(worker.includes('if(p==="/api/health"){try{await q(env,"SELECT 1 AS ok")'));
  assert.ok(worker.includes('D1 health check failed'));
  assert.ok(worker.includes('catalogue_ready:schemaReady'));
  assert.ok(worker.includes('published_products:publishedProducts'));
  assert.ok(worker.includes("SELECT COUNT(*) AS n FROM products WHERE published=1"));
});

test('storefront backend request is bounded and does not automatically issue duplicate retry', () => {
  assert.ok(client.includes('retryable?15000:20000'));
  assert.ok(!client.includes('const max=retryable?2:1'));
  assert.ok(!client.includes('350);continue'));
});

test('homepage starts the catalogue boot once and offers explicit retry on failure', () => {
  assert.ok(store.includes('document.addEventListener(\n  "DOMContentLoaded"'));
  assert.equal((store.match(/\n\s*load\(\);/g) || []).length, 1);
  assert.ok(store.includes('id="gzRetryProducts"'));
});

test('homepage cache key points at the single-attempt D1 client', () => {
  assert.ok(index.includes('/gz-ui.js?v='), 'home loads the single new storefront script');
});

test('stable marketplace router sends ordinary D1 reads around vendor schema bootstrap', () => {
  const start = marketplace.indexOf("async function api(req,e)");
  const route = marketplace.indexOf("if(p==='/api/d1')", start);
  const vendorSchema = marketplace.indexOf("if(p==='/api/vendor-auth')await authSchema(e);else await schema(e);", start);
  assert.ok(start >= 0 && route > start && vendorSchema > route);
  const ordinaryD1 = marketplace.slice(route, vendorSchema);
  assert.ok(ordinaryD1.includes("return legacy.fetch(req,e)"));
  assert.ok(ordinaryD1.includes("b.fn==='create_public_order'"));
  assert.ok(ordinaryD1.includes("if(req.method==='POST'&&b.fn==='create_public_order'){\n  await schema(e);"));
  assert.ok(marketplace.indexOf("if(p==='/api/health')return legacy.fetch(req,e);", start) < vendorSchema);
});

test('storefront script parses and marketplace catalogue is the homepage primary source', () => {
  assert.doesNotThrow(() => new Function(store), 'store.js must parse before any homepage code can run');
  assert.ok(store.includes('/api/marketplace/products?limit=500'));
  assert.ok(store.includes('async function renderDetail()'));
  assert.ok(store.includes('/api/marketplace/products?ids='));
  assert.ok(store.includes('const settingsPromise = sb ? loadSettings()'));
  assert.ok(store.includes('if (document.getElementById("products")) await loadProducts();'));
  assert.match(store, /let images = null;\n\s+if \(sb\)/);
  assert.ok(!store.includes('productLoadError = null;\\\\nlet productLoadPromise'));
});

test('homepage and product page refresh the fixed storefront script cache', async () => {
  const product = await readFile(new URL('../product.html', import.meta.url), 'utf8');
  assert.ok(index.includes('/gz-ui.js?v='), 'home no longer loads the legacy store bundle');
  assert.ok(product.includes('/gz-ui.js?v='), 'product page loads the single new bundle');
});
