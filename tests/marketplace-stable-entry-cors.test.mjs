import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzApplyCors, gzPreflight } from '../cors-policy.mjs';

const allowedOrigin = 'https://grabzone.tech';

test('CORS wrapper adds credentials and exact allowlisted origin to API responses', () => {
  const req = new Request('https://grabzone.nemesiseditzx984.workers.dev/api/marketplace/admin/variations', {
    headers: { Origin: allowedOrigin },
  });
  const response = gzApplyCors(new Response(JSON.stringify({ ok: true })), req, {});
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowedOrigin);
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), 'true');
  assert.match(response.headers.get('Access-Control-Allow-Methods'), /OPTIONS/);
  assert.match(response.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal(response.headers.get('Vary'), 'Origin');
});

test('CORS policy does not expose responses to untrusted origins', () => {
  const req = new Request('https://grabzone.nemesiseditzx984.workers.dev/api/d1', {
    headers: { Origin: 'https://untrusted.example' },
  });
  const response = gzApplyCors(new Response('private'), req, {});
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
});

test('OPTIONS preflight is successful for the main admin origin', () => {
  const req = new Request('https://grabzone.nemesiseditzx984.workers.dev/api/marketplace/admin/variations', {
    method: 'OPTIONS',
    headers: {
      Origin: allowedOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  const response = gzPreflight(req, {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowedOrigin);
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), 'true');
});

test('stable Worker applies CORS to the final response from every routed handler', async () => {
  const entry = await readFile(new URL('../marketplace-stable-entry.mjs', import.meta.url), 'utf8');
  assert.match(entry, /url\.hostname\.endsWith\('\.workers\.dev'\)/);
  assert.match(entry, /url\.hostname='grabzone\.tech'/);
  assert.match(entry, /const res=await gzFinalize\(req,env,await gzRoute\(req,env,ctx\)\);return gzApplyCors\(gzSecure\(res\),req,env\)/);
});

test('account clean URL is served by Cloudflare Assets as account.html', async () => {
  const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const page = await readFile(new URL('../account.html', import.meta.url), 'utf8');
  const routes = config.split('"run_worker_first":')[1]?.split(']')[0] || '';
  assert.ok(!routes.includes('"/account"'));
  assert.ok(!routes.includes('"/account/"'));
  assert.ok(page.includes('gzAccountDashboard'));
  assert.ok(page.includes('customer-account.js'));
  assert.ok(page.includes('data-account-tab="grabpoints"'));
});


test('preview Worker hosts redirect to the canonical production domain', async () => {
  const entry = await readFile(new URL('../marketplace-stable-entry.mjs', import.meta.url), 'utf8');
  assert.match(entry, /Response\.redirect\(url\.toString\(\),302\)/);
  assert.match(entry, /url\.hostname==='www\.grabzone\.tech'/);
});
