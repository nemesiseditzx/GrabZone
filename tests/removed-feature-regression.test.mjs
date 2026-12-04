import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('referral program is absent from storefront, checkout, customer account, admin and Worker code', async () => {
  const files = [
    'index.html',
    'checkout.html',
    'checkout.js',
    'admin.html',
    'rewards-admin.js',
    'rewards-control.html',
    'grabpoints.html',
    'rewards.js',
    'customer-account.html',
    'customer-account.js',
    'account.html',
    'worker.mjs',
    'worker.js',
    'clerk-customer-account.mjs',
    'rewards-eligibility-api.mjs',
    'd1-schema.sql',
    'supabase.sql',
    'location-delivery.sql',
    'business-koro-delivery-migration.sql',
    'migrations/2026-09-28-rewards-eligibility-foundation.sql'
  ];
  for (const path of files) {
    const content = await read(path);
    assert.ok(!content.toLowerCase().includes('referral'), path + ' still contains referral feature code or copy');
  }
});

test('referral admin portal and referral code endpoints are not wired into the Worker', async () => {
  const worker = await read('worker.mjs');
  const auth = await read('clerk-customer-account.mjs');
  assert.ok(!worker.includes('validate_referral_code'));
  assert.ok(!worker.includes('rewards_admin_confirm_referral'));
  assert.ok(!worker.includes('/api/referral-auth'));
  assert.ok(!auth.includes('/api/customer/account/referral'));
  assert.ok(!auth.includes('customer_pending_referrals'));
});

test('admin customer profile is compact and fresh UI is not served from stale cache', async () => {
  const admin = await read('admin.html');
  const rewardsAdmin = await read('rewards-admin.js');
  const worker = await read('worker.mjs');
  assert.ok(!admin.includes('Referral Codes'));
  assert.ok(!admin.includes('Referral Profit'));
  assert.ok(admin.includes('admin.js?v=20261204-profile-clean2'));
  assert.ok(admin.includes('rewards-admin.js?v=20261204-profile-clean2'));
  assert.ok(!rewardsAdmin.includes('m.customerAccount.wallet_id'));
  assert.ok(!rewardsAdmin.includes('a.wallet_id||'));
  assert.ok(worker.includes('Cache-Control","no-store, no-cache, must-revalidate'));
});
