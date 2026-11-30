# Hirfa — Security Review

**INT424 Final Project · Manar Omar (202311439)**

Hirfa is a static website (HTML, CSS, JavaScript on GitHub Pages) that talks directly to Supabase from the browser. That means **anyone can open the browser tools, read the JavaScript, copy the anon key and send their own requests** to the database. The security of the application therefore cannot depend on the website's buttons or hidden pages. It has to be enforced **inside the database**, with Row Level Security (RLS), permissions, constraints and triggers.

This review covers five risks, explaining for each what the risk is, why it is dangerous and how Hirfa prevents it. All the protections are in `database/database.sql`. Each one was tested by logging in as a visitor, as two different customers and as an admin, and by sending requests directly with `curl` (`database/api_tests.sh`).

---

## Risk 1: Exposing secret keys (service-role key or database password)

**What the risk is.** Supabase has two kinds of keys. The **anon (publishable) key** is designed to be public. The **service-role key** and the **database password** bypass all security rules.

**Why it is dangerous.** If the service-role key or the password were in the JavaScript or the GitHub repository, anyone could read, change or delete every customer, order and product. Because the repository is public, a leaked key would be found quickly.

**How Hirfa prevents it.**
- Only the **anon public key** is in the code (`js/supabase-client.js`). A comment in that file explains why it is safe to publish.
- The service-role key and the database password are **never** written in any file, commit or screenshot.
- Because the anon key is public, it has **no special power of its own**. Every table has RLS turned on, so the anon key can only do what the policies in Risks 2–5 allow. Test 4 in `api_tests.sh` reads the customers table with the anon key and gets back an empty list.

---

## Risk 2: Unauthorized access to customer records and orders

**What the risk is.** The `customers`, `orders` and `order_items` tables hold names, emails, phone numbers and home addresses. Without RLS, a visitor could request `/rest/v1/customers?select=*` and download all of it.

**Why it is dangerous.** This would be a personal-data breach. Customers' addresses and phone numbers could be used for fraud, spam or worse, and the shop would break privacy law (for example, the UAE's PDPL).

**How Hirfa prevents it.**
- RLS is **enabled** on all six tables.
- **`customers`:** a logged-in user can only `SELECT` their **own** row (`customer_id = auth.uid()`). Visitors see nothing. There is no INSERT policy at all, because rows are created only by the sign-up trigger.
- **`orders` / `order_items`:** you can only see orders where `customer_id = auth.uid()`, and only the items inside those orders.
- **Reviews are public but anonymous-safe.** They show a display name (copied by a trigger), never the email or phone, so the private `customers` table never has to be opened to visitors.
- **Tested:** a second customer opening `order-confirmation.html?id=<Manar's order>` gets "Order not found", and a visitor `curl` to `/orders` returns `[]`.

```sql
CREATE POLICY "Customers view own orders" ON orders FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR is_admin());
```

---

## Risk 3: Users modifying other users' orders, reviews or profiles, or making themselves admin

**What the risk is.** A logged-in customer could send an `UPDATE` or `DELETE` request with someone else's ID, for example to cancel another person's order, delete their review, or set `is_admin = true` on their own profile.

**Why it is dangerous.** It breaks the integrity of the shop. Orders could be sabotaged, reviews faked or removed, and a customer who became an admin could change every price and see every customer's data.

**How Hirfa prevents it.**
- **Ownership policies** on every write: `USING (customer_id = auth.uid())` for reviews, orders and the customer's own profile. An update aimed at another user's row simply changes **0 rows**.
- **Column-level permissions:** customers may only update `full_name` and `phone` in `customers`, so **`is_admin` and `email` cannot be changed from the website**. On `orders`, only the `status` column can be updated.
  ```sql
  REVOKE UPDATE ON customers FROM anon, authenticated;
  GRANT  UPDATE (full_name, phone) ON customers TO authenticated;
  ```
- **Business rules in a trigger:** a customer can only move their own order from *Pending* to *Cancelled*. Any other status change raises an error. Only admins can set Processing, Shipped or Delivered.
- **A review cannot be moved** to another customer or product: the trigger restores the original `customer_id` and `product_id` on every update.
- **Admin role:** `is_admin` can only be set in the Supabase SQL Editor. The admin pages also check it in the browser, but that check only hides the page. The **real** check is the `is_admin()` function used inside the RLS policies.
- **Tested:** User B updating User A's order → 0 rows. Customer setting `is_admin` → *permission denied for table customers*. Customer setting status to *Delivered* → *You can only cancel an order while it is Pending*.

---

## Risk 4: Accepting invalid, incomplete or manipulated data (including price tampering and XSS)

**What the risk is.** Browser checks can be skipped. Someone could send a negative quantity, an empty address, a rating of 10, or **change the price of an item in their cart** (it is stored in localStorage) to buy a AED 245 lantern for AED 1. They could also put HTML or JavaScript into a review comment (cross-site scripting, XSS).

**Why it is dangerous.** The shop would lose money on manipulated orders, the database would fill with bad data, and a malicious review could run JavaScript in other customers' browsers and steal their login session.

**How Hirfa prevents it (two layers).**
1. **In the browser** (for usability): the registration, checkout, profile, review and admin forms check required fields, email format, phone format, password strength, price and stock, and show clear messages.
2. **In the database** (for security, because it cannot be skipped):
   - **Constraints:** `NOT NULL` on required fields, `CHECK (price > 0)`, `CHECK (stock >= 0)`, `CHECK (quantity BETWEEN 1 AND 20)`, `CHECK (rating BETWEEN 1 AND 5)`, `CHECK (status IN (...))`, `UNIQUE (product_id, customer_id)` on reviews (one review per customer per product).
   - **The price comes from the database, never the browser.** The `order_item_before_insert` trigger copies the real price from `product`, and `recalc_order_total` calculates the order total. The `orders` INSERT policy only accepts `total = 0`.
   - **Stock is checked and reduced in the same step** (with a row lock), so two customers can't buy the last item at once. An order for more than the stock fails with *"Not enough stock"*, and the website deletes the empty order.
   - **Tested:** editing the cart price to AED 1 still produced an order total of **AED 245.00**.
3. **XSS:** every piece of database text is passed through `esc()` before being placed in the page, and the user's name in the menu is set with `textContent`. A review containing `<b>Beautiful</b>` is shown as plain text, not bold.

---

## Risk 5: Unauthorized inserts, updates and deletions of products, and access to analytics

**What the risk is.** Products and categories must be readable by everyone, but if write access were not restricted, anyone with the anon key could add fake products, change prices or delete the catalogue. The analytics functions read every order, so they must not be open to the public.

**Why it is dangerous.** Prices could be set to AED 1, products could be deleted, and the shop's sales figures and customer counts would be exposed to competitors.

**How Hirfa prevents it.**
- **Separate policies per operation:** `SELECT` on `product`/`category` is open to everyone, but `INSERT`, `UPDATE` and `DELETE` require `is_admin()`.
  ```sql
  CREATE POLICY "Anyone can view products" ON product FOR SELECT USING (true);
  CREATE POLICY "Admins update products"   ON product FOR UPDATE TO authenticated
    USING (is_admin()) WITH CHECK (is_admin());
  ```
- **Foreign keys protect history:** `ON DELETE RESTRICT` on `order_items.product_id`, so a product that appears in past orders cannot be deleted (the admin page suggests setting its stock to 0 instead).
- **Analytics functions** (`dashboard_summary`, `top_products`, `sales_by_category`, `sales_by_day`): `EXECUTE` is revoked from `anon`, and each function also starts with `IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'`.
- **`SECURITY DEFINER` functions** are kept small and each sets `search_path = public`, so they cannot be tricked into using another schema's objects.
- **Tested with curl** (anon key): INSERT product → *violates row-level security policy*; PATCH price → `[]`; DELETE → `[]`; `rpc/dashboard_summary` → *permission denied*. Tested as a normal customer: the admin and dashboard pages show "Admins only" and the RPC calls fail.

---

## Summary of RLS policies

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| category | everyone | admin | admin | admin |
| product | everyone | admin | admin | admin |
| customers | own row, admin | *(sign-up trigger only)* | own row: `full_name`, `phone` only | — |
| orders | own orders, admin | own, `Pending`, total 0 | `status` only: own Pending → Cancelled; admin any | own empty Pending order |
| order_items | items of own orders, admin | into own Pending order | — | — |
| reviews | everyone | own | own | own, admin |

## Remaining limitations (honest notes)

- **Payment** is cash on delivery. A real shop would use a payment gateway and confirm payment on a server (for example, a webhook) before saving the order.
- **Email confirmation** is turned off for the demo. In production it should be on, so nobody can register with someone else's email.
- **Rate limiting:** Supabase Auth limits sign-up and login attempts, but the shop has no extra protection against someone placing many fake orders. A CAPTCHA on registration would help.
