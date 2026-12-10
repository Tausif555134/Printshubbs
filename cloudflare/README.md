# Printshubbs Cloudflare production API (no payment gateway)

Cloudflare account uses the existing D1 database `printhubbs-db` with **new** `shop_*` tables (existing legacy tables are preserved).

- Worker: `printhubbs-store-api-v2`
- API: https://printhubbs-store-api-v2.tousifalalm5.workers.dev
- D1 binding: `DB` → `printhubbs-db`
- R2 binding: `ARTWORK` → private bucket `printhubbs-artwork`
- Secret: `ADMIN_KEY` configured on Cloudflare (never in GitHub)
- Checkout: submits unpaid manual quote/order requests; price values are *estimates*, not server-verified retail charges
- Tracking: order reference **and** registered phone number
- Artwork: up to 10 files/order, 10 MB/file; PDF, PNG, JPG and WebP. Private R2 downloads available through admin
- Admin: `/admin-orders.html` with key entry, status, courier, tracking, file download

Cloudflare D1 migration run:

```sql
CREATE TABLE IF NOT EXISTS shop_orders(id TEXT PRIMARY KEY,phone TEXT NOT NULL,customer_json TEXT NOT NULL,items_json TEXT NOT NULL,total_estimate REAL NOT NULL,status TEXT NOT NULL DEFAULT 'Pending Review',payment_status TEXT NOT NULL DEFAULT 'Unpaid',courier TEXT NOT NULL DEFAULT '',tracking_number TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_shop_orders_created ON shop_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shop_orders_phone ON shop_orders(phone);
CREATE TABLE IF NOT EXISTS shop_order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(order_id) REFERENCES shop_orders(id));
CREATE INDEX IF NOT EXISTS idx_shop_events_order ON shop_order_events(order_id,id);
CREATE TABLE IF NOT EXISTS shop_artwork(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,object_key TEXT NOT NULL,filename TEXT NOT NULL,mime_type TEXT NOT NULL,bytes INTEGER NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(order_id) REFERENCES shop_orders(id));
CREATE INDEX IF NOT EXISTS idx_shop_artwork_order ON shop_artwork(order_id);
```

**Security and release limitations**: token-based admin access only, no per-user roles or customer login; public order submission/upload need rate limiting and bot protection before marketing launch; artwork content is MIME/size checked but not virus-scanned. Use HTTPS. Browser integration tests against deployed hosting and a production domain remain necessary. Do not paste admin secret in code or chat. The old Node server (if used) is for static/local legacy behavior and must not be treated as the source of truth for Cloudflare orders.