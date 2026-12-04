import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('clean /account URL is served internally without a redirect',()=>{
  const entry=fs.readFileSync('marketplace-stable-entry.mjs','utf8');
  assert.ok(entry.includes("p==='/account'||p==='/account/'"));
  assert.ok(entry.includes("new URL('/account.html',req.url)"));
});

test('Cloudflare Assets sends clean account paths to the Worker first',()=>{
  for(const file of ['wrangler.jsonc','wrangler.marketplace-dev.jsonc']){
    const config=fs.readFileSync(file,'utf8');
    assert.ok(config.includes('"/account"'));
    assert.ok(config.includes('"/account/"'));
  }
});

test('customer account rendering is deduplicated across Clerk session notifications',()=>{
  const source=fs.readFileSync('customer-account.js','utf8');
  assert.match(source,/renderVersion=0,rendering=false,lastSignedIn=null/);
  assert.match(source,/clerk\.addListener\(update\)/);
});

test('production customer auth never falls back to a Clerk development key',()=>{
  const account=fs.readFileSync('account.html','utf8');
  const entry=fs.readFileSync('marketplace-stable-entry.mjs','utf8');
  const api=fs.readFileSync('customer-account-api.mjs','utf8');
  assert.ok(!account.includes('pk_test_'));
  assert.ok(entry.includes("env?.CLERK_PUBLISHABLE_KEY||''"));
  assert.ok(api.includes("env.CLERK_PUBLISHABLE_KEY||''"));
  assert.ok(!entry.includes("CLERK_PUBLISHABLE_KEY||'pk_test_"));
  assert.ok(!api.includes("CLERK_PUBLISHABLE_KEY||'pk_test_"));
});
