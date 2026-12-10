# Printshubbs security upgrade

This branch hardens order submission and artwork uploads without enabling online payments.

## Added
- D1-backed per-client 10-minute request quotas for orders, tracking, uploads and admin traffic. These are application safeguards, not an alternative to Cloudflare WAF.
- Random **upload capability token**, delivered only to the customer after order creation; only its SHA-256 hash is stored in D1. Uploads no longer accept phone number as authorization.
- Server-side PNG, PDF, JPEG and WebP file-header verification, alongside existing R2 privacy, MIME and size restrictions.
- Audit rows for changes to order status, payment label and courier tracking.
- Optional Turnstile Siteverify logic when `TURNSTILE_SECRET` is configured. Not fully enabled until a corresponding frontend widget/site key is configured.
- Streaming JSON request-size limit and limited retry responses.

## D1 migrations

These were applied to the existing `printhubbs-db`:

```sql
ALTER TABLE shop_orders ADD COLUMN upload_token_hash TEXT;
CREATE TABLE IF NOT EXISTS shop_request_limits (key TEXT NOT NULL,bucket INTEGER NOT NULL,n INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(key,bucket));
CREATE TABLE IF NOT EXISTS shop_admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT NOT NULL,action TEXT NOT NULL,changes_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_shop_audit_created ON shop_admin_audit(created_at DESC);
```

## Release constraints

- Cloudflare D1 is the authoritative order store; old Node server order endpoints should not be public.
- Prices are unverified quotations, not payable invoices. **Do not activate real payments** without server-authoritative catalogue pricing.
- Account-based admin login with MFA, registered user accounts, customer OTP, fraud-resistant order tokens/retention, virus scanning, origin allowlisting, deploy QA and rate limiting at Cloudflare edge are still future work.
- The storefront and API must be deployed together when changing upload authentication. Older checkout versions won't be able to upload artwork to the new API.
- Existing orders created before this migration do not have a new upload token. Ask support to attach files through the admin process (not yet automated).
- Limit cleanup: old `shop_request_limits` rows should be purged periodically after one day.

## Test
```sh
npm run test:cloudflare
npm test
```
