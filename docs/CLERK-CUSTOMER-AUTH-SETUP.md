# Clerk customer account authentication setup

The customer account API is served by the Cloudflare Worker. Clerk's publishable key is public and is already embedded in `account.html`; the backend secret key must be configured as a **Worker secret**. Do not put the secret in source code, `wrangler*.jsonc`, a frontend environment variable, or chat.

## Configure the development Worker

The development site uses Worker `grabzone-marketplace-dev` and config `wrangler.marketplace-dev.jsonc`. The account page no longer contains a hardcoded Clerk key: the Worker injects `CLERK_PUBLISHABLE_KEY` from its environment.

1. Open Cloudflare Dashboard → **Workers & Pages** → **grabzone-marketplace-dev**.
2. Select **Settings** → **Variables and Secrets**.
3. Add a **text variable** named `CLERK_PUBLISHABLE_KEY` with the publishable key (`pk_test_...`) from your development Clerk instance.
4. Add a **secret** named `CLERK_SECRET_KEY` with the matching `sk_test_...` key from that same instance.
5. Save and deploy the development Worker, then hard-refresh `/account`.

CLI alternative for the secret (enter it only at the local Wrangler prompt):

```bash
npx wrangler secret put CLERK_SECRET_KEY --config wrangler.marketplace-dev.jsonc
```

## Configure production separately

The production Worker is named `grabzone` and uses `wrangler.jsonc`. Configure **both** values on that Worker:

- Text variable `CLERK_PUBLISHABLE_KEY`: the production Clerk publishable key (`pk_live_...`).
- Secret `CLERK_SECRET_KEY`: the matching production secret key (`sk_live_...`).

Never pair a `pk_test_` key with an `sk_live_` key, or vice versa. Worker variables and secrets are environment-specific; production settings do not automatically apply to `grabzone-marketplace-dev`. Do not put either secret key in source code, HTML, `wrangler*.jsonc`, or chat.

## Verify

- Open the same environment's `/account` page and sign in.
- The page should load profile data instead of showing “Customer authentication is not configured”.
- In DevTools → Network, `GET /api/customer/account` should return HTTP 200 for a valid Clerk session; 401 means the session token/issuer/authorized-party check failed; 503 means Worker configuration is missing; 502/500 means the backend lookup or D1 operation failed.
- Refresh the page and confirm the Clerk session remains signed in.
- Do not share or commit the secret key. If it was exposed, rotate it in Clerk and update the Worker secret.
