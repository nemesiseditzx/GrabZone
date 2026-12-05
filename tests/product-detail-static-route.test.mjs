import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../marketplace-stable-entry.mjs', import.meta.url), 'utf8');

test('product detail HTML is served from assets before API/vendor routing', () => {
  const route = source.indexOf('// Serve the product detail document directly from Cloudflare Assets.');
  const apiRouter = source.indexOf('const go=await googleOAuth(req,env);');
  assert.ok(route >= 0, 'product detail asset route exists');
  assert.ok(route < apiRouter, 'product detail is handled before API/vendor routing');
  const block = source.slice(route, apiRouter);
  assert.match(block, /p==='\/product\.html'/);
  assert.match(block, /env\.ASSETS\.fetch\(new Request\(req\.url,req\)\)/);
  assert.match(block, /Product page is temporarily unavailable/);
});
