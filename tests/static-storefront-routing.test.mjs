import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../marketplace-stable-entry.mjs', import.meta.url), 'utf8');

test('static storefront pages are served before API and vendor handlers', () => {
  const staticRoute = source.indexOf('// Static storefront pages and assets must bypass the API/vendor routing chain.');
  const googleRoute = source.indexOf('const go=await googleOAuth(req,env);');
  const legacyApiRoute = source.indexOf('legacy=await legacyApiBridge(req,env,ctx,(r)=>null);');
  assert.ok(staticRoute >= 0, 'static asset fast path exists');
  assert.ok(staticRoute < googleRoute, 'static assets are handled before API routing');
  assert.ok(staticRoute < legacyApiRoute, 'static assets bypass the legacy API bridge');
  assert.match(source.slice(staticRoute, googleRoute), /!p\.startsWith\('\/api\/'\)/);
  assert.match(source.slice(staticRoute, googleRoute), /env\.ASSETS\.fetch\(req\)/);
  assert.match(source.slice(staticRoute, googleRoute), /product\.html/);
});

test('API requests are excluded from the static asset fast path', () => {
  const staticRoute = source.indexOf('// Static storefront pages and assets must bypass the API/vendor routing chain.');
  const googleRoute = source.indexOf('const go=await googleOAuth(req,env);');
  const block = source.slice(staticRoute, googleRoute);
  assert.match(block, /!p\.startsWith\('\/api\/'\)/);
});
