import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('customer account routes are handled before legacy API routing and CORS preflight is explicit', async () => {
  const stable = await read('marketplace-stable-entry.mjs');
  assert.match(stable, /import customerAccount from '\.\/clerk-customer-account\.mjs'/);
  assert.match(stable, /if\(p.startsWith\('\/api\/customer\/account\/'\)\)/);
  assert.match(stable, /if\(req\.method==='OPTIONS'\)return gzPreflight\(req,env\)/);
  assert.match(stable, /new URL\('\/account\.html',req\.url\)/);
});

test('Clerk session verification checks RS256 signature, issuer, expiry, and authorized party', async () => {
  const auth = await read('clerk-customer-account.mjs');
  assert.match(auth, /head\.alg!=='RS256'/);
  assert.match(auth, /payload\.iss!==issuer/);
  assert.match(auth, /Number\(payload\.exp\)<=time/);
  assert.match(auth, /allowedParties\(env\)/);
  assert.match(auth, /crypto\.subtle\.verify\('RSASSA-PKCS1-v1_5'/);
  assert.match(auth, /CLERK_SECRET_KEY/);
  assert.doesNotMatch(auth, /pk_live_[A-Za-z0-9]+|sk_live_[A-Za-z0-9]+/);
});

test('customer account data uses Clerk identity and preserves existing phone-keyed rewards tables', async () => {
  const auth = await read('clerk-customer-account.mjs');
  assert.match(auth, /CREATE TABLE IF NOT EXISTS customer_accounts/);
  assert.match(auth, /CREATE TABLE IF NOT EXISTS customer_addresses/);\n  assert.match(auth, /async function provisionRewardsMember/);\n  assert.match(auth, /CREATE TABLE IF NOT EXISTS rewards_vouchers/);\n  assert.match(auth, /referral_code:referralCode,referrals/);
  assert.match(auth, /CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_rewards_phone_unique/);
  assert.match(auth, /FROM customer_points WHERE phone/);
  assert.match(auth, /FROM grabpoints_ledger WHERE phone/);
  assert.match(auth, /FROM rewards_members WHERE/);
  assert.match(auth, /verified email and phone match different GrabPoints accounts/);
  assert.match(auth, /UPDATE orders SET clerk_user_id=\?/);
});

test('new authenticated orders attach Clerk user ID without requiring Clerk for guest COD checkout', async () => {
  const worker = await read('worker.mjs');
  assert.match(worker, /import \{ verifyClerkSession \} from '\.\/clerk-customer-account\.mjs'/);
  assert.match(worker, /async function rpc\(env,fn,a,isAdmin,req\)/);
  assert.match(worker, /rpc\(env,p\.fn,p\.args\|\|\{\},!!s,req\)/);
  assert.match(worker, /let clerkUserId=null;if\(req\)\{try\{clerkUserId=\(await verifyClerkSession\(req,env\)\)\.sub\}catch\{\}\}/);
  assert.match(worker, /"id","clerk_user_id","order_no"/);
});

test('customer account page uses Clerk and never embeds a secret key', async () => {
  const [page, js, link] = await Promise.all([
    read('account.html'), read('customer-account.js'), read('grabzone-customer-account-link.js'),
  ]);
  assert.match(page, /customer-account\.js/);
  assert.match(page, /gzAccountDashboard/);
  assert.match(js, /mountSignIn/);
  assert.match(js, /mountSignUp/);
  assert.match(js, /mountUserProfile/);
  assert.match(js, /Authorization:'Bearer '\+t/);
  assert.match(link, /href='\/account'/);
  assert.doesNotMatch(page + js + link, /sk_live_[A-Za-z0-9]+/);
});
