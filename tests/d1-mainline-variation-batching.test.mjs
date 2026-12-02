import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../marketplace-stable-entry.mjs', import.meta.url), 'utf8');

test('public variation endpoint batches option values, links and images in bounded chunks', () => {
  const start = source.indexOf('async function publicVariations(req,e)');
  const end = source.indexOf('async function shippingSettings(req,e)', start);
  assert.ok(start >= 0 && end > start, 'public variation handler exists');
  const handler = source.slice(start, end);
  assert.ok(handler.includes('for(let offset=0;offset<variationIds.length;offset+=80)'));
  assert.ok(handler.includes('option_id IN ('+"'+marks+'"+')'));
  assert.ok(handler.includes('vo.variation_id IN ('+"'+marks+'"+')'));
  assert.ok(handler.includes('variation_id,image_url FROM variation_images WHERE variation_id IN ('+"'+marks+'"+')'));
  assert.ok(!handler.includes('WHERE vo.variation_id=?'));
  assert.ok(!handler.includes('WHERE variation_id=? ORDER BY sort_order,id'));
  assert.ok(!handler.includes('SELECT * FROM option_values WHERE option_id=?'));
  assert.match(source, /const publicVariationSchemaSetup = new WeakMap\(\)/);
  assert.ok(source.includes('await ensurePublicVariationSchema(e)'));
});

test('shipping schema setup is cached per D1 binding and retries after an initialization failure', () => {
  assert.match(source, /const shippingSettingSetup = new WeakMap\(\)/);
  const worker = readFileSync(new URL('../worker.mjs', import.meta.url), 'utf8');
  assert.match(worker, /const shippingSettingSetup = new WeakMap\(\)/);
  assert.match(worker, /shippingSettingSetup\.get\(env\.DB\)/);
  assert.match(worker, /shippingSettingSetup\.delete\(env\.DB\)/);
  assert.match(source, /let setup=shippingSettingSetup\.get\(e\.DB\)/);
  assert.match(source, /shippingSettingSetup\.set\(e\.DB,setup\)/);
  assert.match(source, /shippingSettingSetup\.delete\(e\.DB\)/);
});
