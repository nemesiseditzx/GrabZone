import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('customer account provisions a stable GrabPoints wallet registry before verification', async () => {
  const auth = await read('clerk-customer-account.mjs');
  assert.ok(auth.includes('CREATE TABLE IF NOT EXISTS customer_wallet_registry'));
  assert.ok(auth.includes('INSERT OR IGNORE INTO customer_wallet_registry'));
  assert.ok(auth.includes('wallet_id:account?.wallet_id||null'));
  assert.ok(auth.includes('wallet_created:!!account?.wallet_id'));
  assert.ok(auth.includes('Verify your email and Bangladesh phone number'));
});

test('referral status distinguishes verification from qualifying-order pending', async () => {
  const auth = await read('clerk-customer-account.mjs');
  const js = await read('customer-account.js');
  assert.ok(auth.includes('pending_verification:true'));
  assert.ok(auth.includes('qualification_pending:true'));
  assert.ok(js.includes('Referral code linked. The referral reward is pending until the qualifying order is completed.'));
  assert.ok(js.includes('Pending qualifying order'));
});

test('customer profile details are optional, validated and persisted to D1', async () => {
  const auth = await read('clerk-customer-account.mjs');
  const js = await read('customer-account.js');
  const html = await read('customer-account.html');
  assert.ok(auth.includes('CREATE TABLE IF NOT EXISTS customer_profile_details'));
  assert.ok(auth.includes('async function profileDetailsRoute'));
  assert.ok(auth.includes('const ages='));
  assert.ok(auth.includes('const genders='));
  assert.ok(auth.includes('/api/customer/account/profile'));
  assert.ok(js.includes('gzCustomerPersonalForm'));
  assert.ok(js.includes('method:\'PATCH\''));
  assert.ok(html.includes('customer-account.js?v=20261204-wallet-profile1'));
});

test('admin GrabPoints page lists customer accounts and referral/wallet status', async () => {
  const worker = await read('worker.mjs');
  const admin = await read('rewards-admin.js');
  const html = await read('admin.html');
  assert.ok(worker.includes('rewards_admin_customer_accounts'));
  assert.ok(worker.includes('await ensureCustomerSchema(env)'));
  assert.ok(worker.includes('customer_pending_referrals'));
  assert.ok(admin.includes('GrabZone customer accounts'));
  assert.ok(admin.includes('Referral: '));
  assert.ok(admin.includes('rewards_admin_customer_accounts'));
  assert.ok(html.includes('rewards-admin.js?v=20261204-customerregistry1'));
});
