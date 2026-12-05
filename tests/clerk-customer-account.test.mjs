import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('customer account routes and CORS preflight are wired in the stable Worker', async () => {
  const stable = await read('marketplace-stable-entry.mjs');
  assert.ok(stable.includes("import customerAccount from './clerk-customer-account.mjs'"));
  assert.ok(stable.includes("if(p.startsWith('/api/customer/account/'))"));
  assert.ok(stable.includes("if(req.method==='OPTIONS')return gzPreflight(req,env)"));
  assert.ok(!stable.includes("target.pathname='/customer-account'"));
  assert.ok(stable.includes("served directly by Cloudflare Assets"));
  const config = await read('wrangler.jsonc');
  const routes = config.split('"run_worker_first":')[1]?.split(']')[0] || '';
  assert.ok(!routes.includes('"/account"'));
  assert.ok(!routes.includes('"/account/"'));
  assert.ok(config.includes('serve account.html directly at /account'));
});

test('Clerk session verification validates RS256, issuer, expiry, and authorized party', async () => {
  const auth = await read('clerk-customer-account.mjs');
  assert.ok(auth.includes("head.alg!=='RS256'"));
  assert.ok(auth.includes("payload.iss!==issuer"));
  assert.ok(auth.includes("Number.isFinite(Number(payload.exp))"));
  assert.ok(auth.includes("allowedParties(env)"));
  assert.ok(auth.includes("const canonical=['https://grabzone.tech','https://www.grabzone.tech']"));
  assert.ok(auth.includes("...configured,...canonical"));
  assert.ok(auth.includes("crypto.subtle.verify('RSASSA-PKCS1-v1_5'"));
  assert.ok(auth.includes("CLERK_SECRET_KEY"));
  assert.ok(auth.includes("secret.startsWith('sk_live_')"));
});

test('customer account links existing rewards records without resetting balances', async () => {
  const auth = await read('clerk-customer-account.mjs');
  assert.ok(auth.includes('CREATE TABLE IF NOT EXISTS customer_accounts'));
  assert.ok(auth.includes('CREATE TABLE IF NOT EXISTS customer_addresses'));
  assert.ok(auth.includes('CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_rewards_phone_unique'));
  assert.ok(auth.includes('async function provisionRewardsMember'));
  assert.ok(auth.includes('FROM customer_points WHERE phone'));
  assert.ok(auth.includes('FROM grabpoints_ledger WHERE phone'));
  assert.ok(auth.includes('FROM rewards_members WHERE'));
  assert.ok(auth.includes('verified email and phone match different GrabPoints accounts'));
  assert.ok(auth.includes('UPDATE orders SET clerk_user_id=?'));
  assert.ok(auth.includes('rewards_vouchers'));
});

test('new authenticated orders attach Clerk user ID while guest COD remains optional', async () => {
  const worker = await read('worker.mjs');
  assert.ok(worker.includes("import { verifyClerkSession, ensureCustomerSchema } from './clerk-customer-account.mjs'"));
  assert.ok(worker.includes('async function rpc(env,fn,a,isAdmin,req)'));
  assert.ok(worker.includes('rpc(env,p.fn,p.args||{},!!s,req)'));
  assert.ok(worker.includes('let clerkUserId=null;if(req){try{clerkUserId=(await verifyClerkSession(req,env)).sub}catch{}}'));
  assert.ok(worker.includes('"id","clerk_user_id","order_no"'));
  assert.ok(worker.includes('ALTER TABLE orders ADD COLUMN clerk_user_id TEXT'));
  assert.ok(worker.includes('if(!clerkAuth){const pin=String(a.p_pin||"")'));
});

test('checkout attaches a Clerk session to new customer orders when available', async () => {
  const [checkoutBridge, d1Client, stable, checkout] = await Promise.all([
    read('clerk-checkout-bridge.js'), read('d1-client.js'), read('marketplace-stable-entry.mjs'), read('checkout.js'),
  ]);
  assert.ok(checkoutBridge.includes('window.gzClerkCustomerToken=sessionToken'));
  assert.ok(d1Client.includes('create_public_order'));
  assert.ok(d1Client.includes('await window.gzClerkCustomerToken()'));
  assert.ok(stable.includes('data-grabzone-clerk-checkout'));
  assert.ok(checkout.includes('setupClerkPrefill'));
  assert.ok(checkout.includes('gzClerkCustomerPrefill'));
  assert.ok(checkout.includes('gzSavedAddressSelect'));
});

test('customer account and legacy GrabPoints entry use the same Clerk login', async () => {
  const [page, js, link, rewards] = await Promise.all([
    read('account.html'), read('customer-account.js'), read('grabzone-customer-account-link.js'), read('rewards.js'),
  ]);
  assert.ok(page.includes('customer-account.js'));
  assert.ok(page.includes('gzAccountDashboard'));
  assert.ok(!page.includes('data-auth-mode'));
  assert.ok(page.includes('.gz-ac-auth{width:100%;max-width:none!important;grid-template-columns:minmax(0,1fr) minmax(380px,460px);}'));
  assert.ok(page.includes('@media(max-width:800px){.gz-ac-auth{grid-template-columns:minmax(0,1fr)!important;max-width:100%!important}'));
  assert.ok(!js.includes("querySelectorAll('[data-auth-mode]')"));
  assert.ok(js.includes('mountSignIn'));
  assert.ok(js.includes('mountSignUp'));
  assert.ok(js.includes("new URL('/account?mode=sign-up',location.origin).href"));
  assert.ok(js.includes("new URL('/account?mode=sign-in',location.origin).href"));
  assert.ok(js.includes('const opts={routing:\'hash\',signUpUrl,signInUrl,'));
  assert.ok(js.includes('mountUserProfile'));
  assert.ok(js.includes('data-clerk-publishable-key'));
  assert.ok(js.includes('window.__internal_ClerkUICtor'));
  assert.ok(js.includes("Authorization:'Bearer '+t"));
  assert.ok(js.includes('gzRedeemForm'));
  assert.ok(js.includes("clerkRewardsRpc('rewards_redeem'"));
  assert.ok(link.includes("link.href='/account'"));
  assert.ok(rewards.includes("window.location.href='/account?tab=grabpoints'"));
  assert.ok(!page.includes('sk_live_')&&!js.includes('sk_live_')&&!link.includes('sk_live_'));
});


test('homepage GrabPoints CTA opens the shared customer account instead of the legacy PIN modal', async () => {
  const page = await read('index.html');
  assert.ok(page.includes('<a id="gzPublicPointsCheck" class="btn btn-dark" href="/account?tab=grabpoints">🎁 Open GrabPoints</a>'));
  assert.ok(!page.includes("document.getElementById('gzPublicPointsCheck')?.addEventListener('click',gzPublicPoints)"));
});

test('legacy GrabPoints page redirects to the shared customer account', async () => {
  const page = await read('grabpoints.html');
  assert.ok(page.includes('location.replace("/account?tab=grabpoints")'));
});

test('customer signup keeps verification UI mounted and uses supported redirect props', async () => {
  const js = await read('customer-account.js');
  const showAuth = js.slice(js.indexOf('function showAuth('), js.indexOf('async function token('));
  assert.ok(showAuth.includes('signUpForceRedirectUrl'));
  assert.ok(showAuth.includes('signInForceRedirectUrl'));
  assert.ok(!showAuth.includes('afterSignUpUrl'));
  assert.ok(!showAuth.includes('afterSignInUrl'));
  const listener = js.slice(js.indexOf('Clerk.addListener('), js.indexOf('init();'));
  assert.match(listener, /else if\(hasAuthenticatedUser\)/);
  assert.match(listener, /Preserve the mounted signup UI/);
  assert.ok(js.includes('if(accountLoadPromise)return accountLoadPromise'));
});

test('preview deployment provisions its own Clerk configuration and authorizes preview origin', async () => {
  const workflow = await read('.github/workflows/deploy-customer-profile-preview.yml');
  assert.ok(workflow.includes('GZ_PREVIEW_CLERK_PUBLISHABLE_KEY'));
  assert.ok(workflow.includes('GZ_PREVIEW_CLERK_SECRET_KEY'));
  assert.ok(workflow.includes('GZ_PREVIEW_CLERK_ISSUER'));
  assert.ok(workflow.includes('secret bulk /tmp/gz-preview-clerk-secrets.json'));
  assert.ok(workflow.includes('grabzone-customer-profile-preview.nemesiseditzx984.workers.dev'));
  assert.ok(workflow.includes('signup requires GZ_PREVIEW_CLERK_PUBLISHABLE_KEY'));
});

test('customer account page keeps its mobile dock out of desktop document flow', async () => {
  const page = await read('account.html');
  assert.ok(page.includes('gz-account-auth-layout-fix'));
  assert.match(page, /\.gz-account-mobile-dock\{display:none!important\}/);
  assert.ok(page.includes('position:fixed!important'));
  assert.ok(page.includes('env(safe-area-inset-bottom)'));
  assert.ok(page.includes('gz-account-embedded .gz-account-mobile-dock{display:none!important}'));
});

test('signup surfaces mount errors without referral metadata', async () => {
  const js = await read('customer-account.js');
  const showAuth = js.slice(js.indexOf('function showAuth('), js.indexOf('async function token()'));
  assert.ok(showAuth.includes('Could not open '));
  assert.ok(showAuth.includes('data-auth-retry'));
  assert.ok(!showAuth.includes('unsafeMetadata'));
  assert.ok(!js.includes('grabzone_referral_code'));
});

test('customer auth initializes Clerk instead of blocking account access on a publishable-key prefix', async () => {
  const js = await read('customer-account.js');
  assert.ok(js.includes("API+'/api/customer/account/config'"));
  assert.ok(js.includes('await loadClerk(cfg.publishableKey)'));
  assert.ok(js.includes('return}await loadClerk(cfg.publishableKey)'));
  assert.ok(!js.includes('return}// Initialize Clerk'));
  assert.ok(!js.includes("cfg.publishableKey.startsWith('pk_test_')"));
});

test('customer account pages mount Clerk into a valid element and fail visibly instead of hanging', async () => {
  const [account, customerPage, js, worker] = await Promise.all([
    read('account.html'), read('customer-account.html'), read('customer-account.js'), read('worker.mjs'),
  ]);
  assert.ok(account.includes('<div id="gzClerkAuthMount" class="gz-ac-authmount">'));
  assert.ok(customerPage.includes('<div id="gzClerkAuthMount" class="gz-ac-authmount">'));
  assert.ok(!account.includes('id="gzClerkAuthMount class='));
  assert.ok(!customerPage.includes('id="gzClerkAuthMount class='));
  assert.ok(account.includes('customer-account.js?v=20261204-clerkconfigdiag1'));
  assert.ok(customerPage.includes('customer-account.js?v=20261204-clerkconfigdiag1'));
  assert.ok(js.includes('Clerk authentication SDK timed out'));
  assert.ok(js.includes('Authentication form did not finish loading'));
  assert.ok(js.includes('The customer account page is missing its Clerk sign-in mount'));
  assert.ok(worker.includes('"/account.html","/customer-account.html"'));
  assert.ok(worker.includes('Cache-Control","no-store, no-cache, must-revalidate'));
});

test('production Clerk config reports safe key-type diagnostics without exposing key values', async () => {
  const [auth, js, account, customerPage] = await Promise.all([
    read('clerk-customer-account.mjs'), read('customer-account.js'), read('account.html'), read('customer-account.html'),
  ]);
  assert.ok(auth.includes("key.startsWith('pk_live_')?'live':key.startsWith('pk_test_')?'test'"));
  assert.ok(auth.includes("secret.startsWith('sk_live_')?'live':secret.startsWith('sk_test_')?'test'"));
  assert.ok(auth.includes("'production_key_format_unrecognized'"));
  assert.ok(auth.includes('const diagnostics={publishableKeyType,secretKeyType,issuerConfigured:!!issuer,productionHost}'));
  assert.ok(!auth.includes('return json({configured:false,publishableKey:key,secretKey:secret'));
  assert.ok(js.includes('Publishable key: '+"'+d.publishableKeyType"));
  assert.ok(js.includes('Secret key: '+"'+d.secretKeyType"));
  assert.ok(js.includes('Diagnostic shows key type only; it never displays key values.'));
  assert.ok(account.includes('customer-account.js?v=20261204-clerkconfigdiag1'));
  assert.ok(customerPage.includes('customer-account.js?v=20261204-clerkconfigdiag1'));
});
