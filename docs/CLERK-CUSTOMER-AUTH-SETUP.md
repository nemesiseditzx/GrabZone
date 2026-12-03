# Clerk customer account authentication setup

The customer account API is served by the Cloudflare Worker. Clerk's publishable key is public and is already embedded in `account.html`; the backend secret key must be configured as a **Worker secret**. Do not put the secret in source code, `wrangler*.jsonc`, a frontend environment variable, or chat.

## Configure the development Worker

The current development site uses the Worker named `grabzone-marketplace-dev` and config `wrangler.marketplace-dev.jsonc`.

1. Open Cloudflare Dashboard → **Workers & Pages** → **grabzone-marketplace-dev**.
2. Select **Settings** → **Variables and Secrets** (or **Secrets**).
3. Add a secret with the exact name `CLERK_SECRET_KEY`.
4. Copy the **Secret key** from the same Clerk application/instance whose publishable key begins with `pk_test_` in `account.html`. Use the matching `sk_test_` key, not a production/live key.
5. Save/deploy the Worker, then hard-refresh the development site.

CLI alternative, run from the repository root and enter the key only at the local Wrangler prompt:

```bash
npx wrangler secret put CLERK_SECRET_KEY --config wrangler.marketplace-dev.jsonc
```

## Configure production separately

The production Worker is named `grabzone` and uses `wrangler.jsonc`. Secrets are scoped to a Worker/environment, so a secret configured on `grabzone` does **not** automatically exist on `grabzone-marketplace-dev`, and vice versa.

For production, add the matching production Clerk application's `sk_live_` key as `CLERK_SECRET_KEY` to the `grabzone` Worker only after the production frontend uses that application's `pk_live_` key. Keep test and live keys paired.

## Verify

- Open the same environment's `/account` page and sign in.
- The page should load profile data instead of showing “Customer authentication is not configured”.
- In DevTools → Network, `GET /api/customer/account` should return HTTP 200 for a valid Clerk session; 401 means the session token/issuer/authorized-party check failed; 503 means Worker configuration is missing; 502/500 means the backend lookup or D1 operation failed.
- Refresh the page and confirm the Clerk session remains signed in.
- Do not share or commit the secret key. If it was exposed, rotate it in Clerk and update the Worker secret.
