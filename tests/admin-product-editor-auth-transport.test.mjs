import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('admin product editor uses the shared authenticated API transport', async () => {
  const [editor, adminHtml] = await Promise.all([
    readFile(new URL('../admin-product-editor-mirror.js', import.meta.url), 'utf8'),
    readFile(new URL('../admin.html', import.meta.url), 'utf8'),
  ]);

  assert.match(editor, /const API_BASE=String\(window\.GRABZONE_CONFIG\?\.backendUrl\|\|''\)/);
  assert.match(editor, /const transport=window\.gzAuthFetch\|\|fetch/);
  assert.match(editor, /return transport\(url\.href,\{\.\.\.options,credentials:'include',cache:'no-store'\}\)/);

  for (const route of [
    '/api/vendor/admin/categories',
    '/api/vendor/admin/vendors',
  ]) {
    assert.ok(editor.includes(`apiRequest('${route}')`), `Expected authenticated request for ${route}`);
  }

  assert.match(editor, /apiRequest\(target,\{method,headers:\{'Content-Type':'application\/json'\}/);
  assert.doesNotMatch(editor, /fetch\(['"]\/api\/vendor\/admin\//);
  assert.doesNotMatch(editor, /fetch\(target,/);
  assert.match(editor, /const productSection=\$\('#tab-products'\)\|\|\$\('#products'\);if\(productSection\)window\.scrollTo/);
  assert.match(adminHtml, /admin-product-editor-mirror\.js\?v=20261202-authtransport2-scrollguard/);
});
