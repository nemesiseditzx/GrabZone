# Clerk Customer Account + GrabPoints Integration

## Architecture

- Clerk is the authentication provider and source of customer identity (`clerk_user_id`).
- GrabZone D1 remains the source of truth for customer account links, orders, delivery addresses, GrabPoints balances/ledger, rewards membership, and referral data.
- Admin and vendor authentication remain separate.
- Guest COD checkout remains available and unchanged.
- New orders attach the verified Clerk `user_id` when a Clerk session is present. Orders created before account linking are claimed only after Clerk verifies the customer's email or phone.
- Existing phone-keyed GrabPoints balances and rewards-member records are linked, not recreated or reset. If a customer has verified email and phone but no legacy rewards member, a member record and referral code are provisioned under their Clerk identity.

## Clerk application setup

1. Create a Clerk application for GrabZone.
2. Enable the sign-in methods intended for launch (recommended: email + password) and require email verification. Phone verification can be enabled if phone-based account linking is needed.
3. Add the production frontend domain(s) in Clerk's allowed domains/origins.
4. Configure the Worker environment variables below. Never place the Clerk secret key in `config.js`, frontend HTML, or browser code.

## Cloudflare Worker variables/secrets

| Variable | Type | Purpose |
|---|---|---|
| `CLERK_PUBLISHABLE_KEY` | Worker variable | Public Clerk publishable key; returned by the account config endpoint |
| `CLERK_SECRET_KEY` | Worker secret | Calls Clerk Backend API to read the authenticated user's verified email/phone |
| `CLERK_ISSUER` | Worker variable | Exact `iss` value from a Clerk session JWT |
| `CLERK_JWKS_URL` | Worker variable, optional | Clerk Frontend API JWKS URL; defaults to `<issuer>/.well-known/jwks.json` |
| `CLERK_AUTHORIZED_PARTIES` | Worker variable | Comma-separated allowed `azp` values, e.g. `https://grabzone.tech,https://www.grabzone.tech` |

For a preview environment, use that Clerk instance's own issuer, JWKS URL, keys, and authorized parties. Do not mix production and preview Clerk credentials.

## D1 changes

The Worker schema adds `orders.clerk_user_id`. Customer account schema setup creates:

- `customer_accounts`: one Clerk identity mapped to verified contact details and legacy rewards member/phone
- `customer_addresses`: saved addresses owned by Clerk user ID

Existing `customer_points`, `grabpoints_ledger`, `rewards_members`, and `membership_tiers` remain authoritative. No balance or tier is recalculated during linking.

A verified identity that matches more than one legacy rewards member, or a wallet already linked to another Clerk user, receives a conflict response. The system does not automatically merge points.

## Test checklist before production release

- Clerk sign-up, email verification, sign-in, sign-out, and expired session behavior
- Invalid signature, wrong issuer, expired token, and unauthorized `azp` are rejected
- Missing Worker Clerk configuration fails closed for account APIs; guest checkout still works
- Existing verified email/phone links the matching GrabPoints account exactly once
- Existing points balance, ledger history, member tier override, cashback rate, vouchers, and referral history remain unchanged\n- New customer referral codes apply through the Clerk account and the same pending referral workflow\n- GrabPoints voucher redemption works through Clerk session authentication; the legacy PIN login is no longer the customer-facing entry point
- Conflicting legacy accounts return a support message and do not move points
- New authenticated COD order stores Clerk user ID; guest order remains unlinked
- Verified legacy orders are claimed once; another customer's order cannot be read by ID
- Address CRUD is restricted to the signed-in Clerk user
- Admin/vendor authentication and current COD checkout regression tests pass
