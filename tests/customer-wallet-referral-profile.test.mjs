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
  assert.ok(auth.includes("genders=['','female','male','non_binary','other','prefer_not_to_say']"));
  assert.ok(auth.includes('/api/customer/account/profile'));
  assert.ok(js.includes('gzCustomerPersonalForm'));
  assert.ok(js.includes('method:\'PATCH\''));
  assert.ok(html.includes('customer-account.js?v=20261204-vouchersreceipt2'));
});

test('admin GrabPoints uses one responsive customer/member profile and one GP balance', async () => {
  const worker = await read('worker.mjs');
  const auth = await read('clerk-customer-account.mjs');
  const admin = await read('rewards-admin.js');
  const d1 = await read('d1-client.js');
  const html = await read('admin.html');
  assert.ok(worker.includes('rewards_admin_customer_accounts'));
  assert.ok(worker.includes('await ensureCustomerSchema(env)'));
  assert.ok(worker.includes('customer_pending_referrals'));
  assert.ok(worker.includes('COALESCE(cp.total_earned,0) AS total_earned'));
  assert.ok(worker.includes('COALESCE(cp.total_redeemed,0) AS total_redeemed'));
  assert.ok(worker.includes('member_referral_codes mrc'));
  assert.ok(auth.includes('CREATE TABLE IF NOT EXISTS member_referral_codes'));
  assert.ok(admin.includes('rewards_admin_customer_accounts'));
  assert.ok(admin.includes('m.customerAccount=account||null'));
  assert.ok(admin.includes('ONE CUSTOMER · GRABPOINTS MEMBER'));
  assert.ok(admin.includes('grid-template-columns:minmax(0,1.65fr)'));
  assert.ok(d1.includes("!/^rewards_admin_/.test(String(fn||''))"));
  assert.ok(html.includes('d1-client.js?v=20261204rewardadmin-tokenfix1'));
  assert.ok(html.includes('rewards-admin.js?v=20261204-referral-confirm1'));
  assert.ok(!html.includes('Customer balances'));
  assert.ok(!html.includes("sb.from('customer_points')"));
});
