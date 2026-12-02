# GrabZone repository re-audit — 2026-12-02

## Baseline

- Audited branch: `main`
- Baseline commit: `30ceaa8f5c3207061be27a6679dccf99ce9908a9`
- Mobile integration validation: successful run `45912729549` (Node regression tests, changed JS/HTML syntax, Wrangler dry-run).
- Cloudflare Worker deployment after the mobile merge: successful run `45912789248`.
- The successful main validation is a baseline snapshot; it does not establish live browser, remote D1/R2, or all user journeys as tested.

## Root cause of the prior backend integration regression

PR #46 copied vendor-system-dev versions of several current-main files wholesale. That branch is 352 commits ahead and 74 behind main, and it had replaced main's compatibility code. CI then caught regressions including:

- Vendor variation PATCH did not persist `min_qty` / `max_qty` and reset them.
- Vendor authentication used case-sensitive `Active` checks and omitted legacy `active` / status schema compatibility.
- Checkout order guard used a wrong continuation argument (`ctx,next` instead of `next`).
- Checkout vendor-status validation was case-sensitive.
- Clean store routing was already present in main; replacing the entire Worker added unrelated schema/rewards changes.
- The first broad integration test run reported 18 failures; after narrowing scope, the latest PR #46 run still failed 6 main regression assertions.

PR #46 is now draft and must not be merged as-is.

## Current focused remediation

- Ported the mainline public variation endpoint to batch option-value, variation-option and image hydration in bounded chunks of 80 IDs, replacing N+1 reads. Added a per-D1-binding WeakMap cache for shipping schema initialization, with retry after failure. Added regression tests for both.
- Restored the feedback survey API and clean slug route wiring in the Worker entry, added the required Wrangler `run_worker_first` route and linked survey cards to stable slugs. Fixed the survey route's previous early use of `finish` before its initialization.
- Cached survey schema setup per D1 binding, added supporting survey indexes, and changed survey analytics to SQL aggregates rather than loading every response timestamp into memory.

PR #47 was based directly on main, not on the diverged vendor branch, and merged on 2026-12-02 as `730285b8c0215d1c389d7fc907cf61dbd77ba522`. It ports the variation matrix implementation while preserving main's auth, checkout and Worker contracts. It includes bounded matrix expansion, atomic rebuild, option-link repair, duplicate active-row repair, and regression tests. CI run `46976338613` passed, including regression tests and Wrangler dry-run. Cloudflare Worker deployment run `46976476363` passed. No production D1/R2 migration or live data mutation was performed from this chat.

## Open branch/PR reconciliation

The compare endpoint was re-run after PR #47 merged into main. These are commit/file divergence signals, not approval to merge:

| Candidate | Ahead | Behind | Review decision |
|---|---:|---:|---|
| vendor-system-dev / PR #44 | 352 | 75 | Do not bulk merge; audit each feature/file |
| full renovation / PR #32 | 195 | 64 | Large stale branch; port tested fixes only |
| checkout reliability / PR #34 | 236 | 64 | Large stale branch; port selected checkout fixes only |
| platform API reliability / PR #40 | 23 | 75 | Review targeted D1/query/auth fixes |
| variation link integrity / PR #39 | 13 | 75 | Review with variation matrix tests |
| public variation batching / PR #38 | 23 | 75 | Review performance changes and query correctness |
| mobile UI / PR #11 | 1 | 556 | Target is vendor-system-dev; main mobile slice already merged separately |
| shipping schema cache / PR #29 | 1 | 67 | Review one-file change against current schema |
| survey analytics / PR #28 | 1 | 67 | Review one-file query change |
| marketplace variation query / PR #27 | 1 | 67 | Review one-file query change |
| survey D1 performance / PR #26 | 1 | 67 | Review one-file query change |
| survey revert / PR #25 | 5 | 67 | Compare reports no changed files; inspect before action |
| survey clean links / PR #24 | 11 | 67 | Review four files; verify route and Wrangler config |
| current backend reconcile / PR #46 | 14 | 0 | Draft; superseded by PR #47 |

## Feature-level release checklist

The repository contains public storefront, product detail/gallery, cart, COD checkout, order tracking, vendor onboarding/dashboard, vendor product/variation management, admin controls, vendor orders/commission/shipping, GrabPoints/rewards, referral code/portal, Mystery Deal/Box logic, surveys, analytics/pixel, Cloudflare Worker/D1/R2 routing and several legacy compatibility wrappers.

The following must be exercised against a disposable preview D1/R2 environment before claiming full release readiness:

1. Customer search/category/filter/pagination and product image fallback.
2. Simple/variable product CRUD, SKU, price, sale price, quantity bounds, tracked/untracked stock, matrix regeneration and disable/archive.
3. Vendor login/session compatibility, server-side vendor ownership and admin/vendor route authorization.
4. COD checkout price authority, stock reservation, multi-vendor order split, idempotency, retry/finalization, cancellation/restock and order tracking.
5. Vendor coupon, platform commission, shipping, referral attribution, rewards voucher/GrabPoints and Mystery Deal claim/rollback.
6. Survey links/assets, analytics query bounds, R2 image upload/routing, responsive admin/vendor/storefront UI.
7. Remote D1 schema compatibility and Wrangler environment/binding verification.

No production D1/R2 migration is authorized by this report. The existing Wrangler configuration points at named D1/R2 resources; verify a separate disposable environment before browser/API integration testing.

## Release status

- Main baseline: previously validated and deployed.
- PR #47: focused backend fix, awaiting CI and review.
- Full repository: re-audit in progress; not yet certified production-ready.
- Merge policy: merge only focused slices after green tests and compatibility review. Do not merge PR #44 or other high-divergence branches wholesale.
