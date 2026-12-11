# Printshubbs — Better Auth staging integration

**Status: source staged, not serving live customers.** The current Cloudflare Worker, legacy customer authentication, existing admin MFA and checkout remain untouched.

## Architecture

- Separate Cloudflare Worker implementing the real `better-auth` package.
- Same Cloudflare D1 database as the order system, with **new namespaced tables** (`ba_user`, `ba_session`, `ba_account`, `ba_verification`). Do not use the existing `shop_customers` or `shop_customer_sessions` tables directly.
- Next stage: expose **same-origin** `/api/auth/*` via the main website (e.g. Vercel rewrite to the auth Worker) to avoid third-party cookie issues.
- Email/password authentication with mandatory email verification and password-reset callbacks is available in code. The endpoints fail closed with 503 until a verified Resend email sender is configured. Google OAuth is conditional on `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
- New sessions use Better Auth cookies; do not put session tokens in sessionStorage.

## Build / validation

```bash
cd cloudflare/better-auth
npm install
npm run check
npm test
npm run build
```

Required secret bindings (never commit values): `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `AUTH_FROM_EMAIL` (verified sending address). Optional Google OAuth secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

The new Worker needs `nodejs_compat` or compatibility date >= 2026-08-04 (Cloudflare guidance). Set the Worker secret `BETTER_AUTH_SECRET` (>=32 cryptographically random characters) through Cloudflare, never in GitHub source code.

**Do not deploy or activate** until the following release gates are satisfied:

1. Generate and review **actual schema for the pinned Better Auth package** using its CLI or `getMigrations` against a disposable D1 database. Apply to a copy first; do not infer table layouts from old documentation or run migrations against the live database blindly.
2. Test email/password register, logout, get-session, secure cookie properties, CSRF, rate limiting and OAuth callbacks. The code requires verified email, but the sender must still be configured and delivery verified. Do not claim verification emails are currently delivered.
3. Configure Google OAuth redirect URI `https://www.printhubbs.in/api/auth/callback/google` through Google Cloud console, and bind credentials as Cloudflare secrets. Google sign-in is unavailable until then.
4. Map Better Auth user IDs to existing `shop_customers.id` with a separate verified linking flow. **Never link based only on an unverified email address.** Orders use `shop_orders.customer_id`, so a login migration without this bridge would hide historical order history.
5. Preserve legacy login, order APIs, guest checkout, admin MFA and artwork upload behavior through an opt-in canary. Only after tested migration, switch customer UI and checkout to cookie-backed sessions.
6. Enable abuse protection, configure Resend with a verified sender domain, and test outbound verification/password-reset email before shipping. Missing Resend bindings cause email signup/reset endpoints to return 503; keep the new registration route inaccessible from the live frontend.
7. Backup and verify the D1 restore procedure before any table changes. Rollback must remove the route, not delete customer records.

## Customer data inventory (2026-12-11)

At time of review: `shop_customers`: 0 records, `shop_customer_sessions`: 0, `shop_orders`: 1. Counts may change; recheck before migration.

## Security notes

Do not enable Better Auth built-in admin plugin as a shortcut for the order manager. Map roles and permissions carefully and preserve the existing administrator authentication until MFA and role-management have passed a separate audit.

The initial code sets `requireEmailVerification: true`, but email cannot be delivered until Resend bindings are configured. The new Worker remains staged; production deployment must also be gated on real email delivery and recovery tests.
