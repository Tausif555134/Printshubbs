# Printshubbs product and inventory management

## Admin
Open `/admin-orders.html`, authenticate, then select **Product Settings**.

- **Add Product** creates a `custom-...` SKU with name, category, description, image URL, quantity-based price tiers and stock settings.
- **Edit** updates existing or newly added products and their quantity-based prices, stock, name, image and category.
- **Publish / Unpublish** controls whether a product appears in public listings and whether new order requests can be accepted.
- **Track stock** enables a printed-unit limit. When enabled, stock `0` means out of stock. When disabled, requests have no automatic stock cap.
- Existing static catalogue products remain in `js/data.js` with D1 overrides; new custom products are stored in `shop_custom_products` in D1.
- The public `GET /api/catalog` endpoint merges D1 overrides and custom products into the storefront.

## Important stock semantics

Printing jobs use quantity tiers (e.g. 100 printed units at ₹250), so stock is tracked in **printed units**, not order count.
**Order requests do not automatically deduct stock.** Printing jobs may be rejected or quoted manually; the administrator updates available stock when materials or finished stock change. The backend rejects a request if aggregate requested units exceed tracked stock at submission time, and rejects unpublished or out-of-stock products.

## Pricing

Quantity-tier prices are validated and saved in Cloudflare D1. Checkout calculates a server-side tier reference independent of the browser's claimed total. It is **not a payable invoice**, and final prices still require administrator approval due to customization, delivery, taxes, discounts and special print finishing. Payments remain disabled.

## D1 migrations

```sql
CREATE TABLE IF NOT EXISTS shop_custom_products(id TEXT PRIMARY KEY, product_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_shop_custom_products_updated ON shop_custom_products(updated_at DESC);
CREATE TABLE IF NOT EXISTS shop_inventory_reservations(order_id TEXT NOT NULL,product_id TEXT NOT NULL,quantity INTEGER NOT NULL,PRIMARY KEY(order_id,product_id));
```

Avoid exposing private admin access keys in client JavaScript. A custom product image must use a trusted HTTPS URL or an existing catalogue image path. A dedicated R2 image uploader is not included.
