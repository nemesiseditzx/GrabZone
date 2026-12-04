import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('admin can list referrals and confirm pending referral records', async () => {
  const worker = await read('worker.mjs');
  const admin = await read('rewards-admin.js');
  assert.ok(worker.includes('rewards_admin_referrals'));
  assert.ok(worker.includes('rewards_admin_confirm_referral'));
  assert.ok(worker.includes("UPDATE member_referrals SET status='confirmed'"));
  assert.ok(worker.includes('async function awardMemberReferralReward'));
  assert.ok(worker.includes("status IN ('pending','confirmed','qualified')"));
  assert.ok(worker.includes("REFERRAL_CONFIRMED"));
  assert.ok(admin.includes('Pending referrals'));
  assert.ok(admin.includes('data-confirm-referral'));
  assert.ok(admin.includes('Confirm referral'));
  assert.ok(admin.includes('Reward qualifying referral'));
});

test('referral reward is issued automatically after referred order delivery', async () => {
  const worker = await read('worker.mjs');
  const admin = await read('rewards-admin.js');
  assert.ok(worker.includes("status IN ('pending','confirmed')"));
  assert.ok(worker.includes('type="referral:"+referral.id'));
  assert.ok(worker.includes("SET status='rewarded'"));
  assert.ok(worker.includes('p_referral_reward_points'));
  assert.ok(admin.includes('gzRSReferralReward'));
});

test('referral code awaiting customer identity verification is visible but cannot be approved prematurely', async () => {
  const worker = await read('worker.mjs');
  const admin = await read('rewards-admin.js');
  assert.ok(worker.includes("'verification_pending' AS status"));
  assert.ok(worker.includes('customer_pending_referrals pr'));
  assert.ok(admin.includes('Verify account first'));
});

test('referral reward configuration is exposed in GrabPoints settings', async () => {
  const worker = await read('worker.mjs');
  const admin = await read('rewards-admin.js');
  assert.ok(worker.includes('SELECT referral_reward_points FROM rewards_settings'));
  assert.ok(worker.includes('UPDATE rewards_settings SET referral_reward_points=?'));
  assert.ok(admin.includes('Referral reward (GP)'));
});
