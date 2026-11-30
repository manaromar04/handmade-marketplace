-- =====================================================================
-- Hirfa — Handmade Products Marketplace
-- INT424 Final Project · Manar Omar (202311439)
--
-- Run this whole file ONCE in Supabase: SQL Editor → + New query → paste → Run.
-- It creates the tables, relationships, security (RLS) rules, helper
-- functions, and sample data. It is safe to re-run: it drops and recreates
-- everything it owns.
--
-- Contents
--   1. Tables            category, product, customers, orders, order_items, reviews
--   2. Helper functions  is_admin(), sign-up trigger, price/stock/total triggers
--   3. Row Level Security policies
--   4. Smart search + analytics functions (called with supabaseClient.rpc)
--   5. Sample data
-- =====================================================================

-- ---------- 0. Clean start (only drops objects created by this script) ----------
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP VIEW  IF EXISTS product_rating_summary;
DROP TABLE IF EXISTS reviews, order_items, orders, customers, product, category CASCADE;
DROP FUNCTION IF EXISTS is_admin() CASCADE;
DROP FUNCTION IF EXISTS handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS order_item_before_insert() CASCADE;
DROP FUNCTION IF EXISTS recalc_order_total() CASCADE;
DROP FUNCTION IF EXISTS order_status_changed() CASCADE;
DROP FUNCTION IF EXISTS review_before_write() CASCADE;
DROP FUNCTION IF EXISTS search_products(text, int, numeric, numeric, boolean, numeric, text) CASCADE;
DROP FUNCTION IF EXISTS dashboard_summary() CASCADE;
DROP FUNCTION IF EXISTS top_products(int) CASCADE;
DROP FUNCTION IF EXISTS sales_by_category() CASCADE;
DROP FUNCTION IF EXISTS sales_by_day(int) CASCADE;


-- =====================================================================
-- 1. TABLES
-- =====================================================================

-- Product categories (Jewelry, Decorations, Candles, Accessories, Gifts)
CREATE TABLE category (
  category_id    SERIAL PRIMARY KEY,
  category_name  VARCHAR(60)  NOT NULL UNIQUE,
  description    TEXT,
  image_url      TEXT
);

-- Handmade products. Each product belongs to exactly one category.
CREATE TABLE product (
  product_id   SERIAL PRIMARY KEY,
  category_id  INT           NOT NULL REFERENCES category(category_id) ON DELETE RESTRICT,
  name         VARCHAR(120)  NOT NULL,
  description  TEXT          NOT NULL,
  price        NUMERIC(10,2) NOT NULL CHECK (price > 0),
  stock        INT           NOT NULL DEFAULT 0 CHECK (stock >= 0),
  artisan      VARCHAR(80)   NOT NULL,          -- the maker of the product
  materials    VARCHAR(160),
  image_url    TEXT,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Customer profiles. For registered users, customer_id is the same UUID as
-- auth.users.id (Supabase Auth), so RLS can compare it with auth.uid().
-- A trigger (section 2) creates this row automatically when someone signs up.
CREATE TABLE customers (
  customer_id  UUID         PRIMARY KEY,
  full_name    VARCHAR(100) NOT NULL,
  email        VARCHAR(255) NOT NULL UNIQUE,
  phone        VARCHAR(20),
  is_admin     BOOLEAN      NOT NULL DEFAULT false,  -- only changeable from the SQL Editor
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- One row per checkout.
CREATE TABLE orders (
  order_id          SERIAL PRIMARY KEY,
  customer_id       UUID          NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
  order_date        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  status            VARCHAR(20)   NOT NULL DEFAULT 'Pending'
                    CHECK (status IN ('Pending','Processing','Shipped','Delivered','Cancelled')),
  total             NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (total >= 0),  -- calculated by trigger
  shipping_name     VARCHAR(100)  NOT NULL,
  shipping_address  VARCHAR(255)  NOT NULL,
  shipping_city     VARCHAR(60)   NOT NULL,
  phone             VARCHAR(20)   NOT NULL
);

-- The products inside each order (many-to-many between orders and product).
CREATE TABLE order_items (
  order_item_id  SERIAL PRIMARY KEY,
  order_id       INT           NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  product_id     INT           NOT NULL REFERENCES product(product_id) ON DELETE RESTRICT,
  quantity       INT           NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  unit_price     NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),  -- copied from product by trigger
  UNIQUE (order_id, product_id)
);

-- Additional feature (Project 3): product reviews and ratings.
-- One review per customer per product (UNIQUE constraint).
CREATE TABLE reviews (
  review_id      SERIAL PRIMARY KEY,
  product_id     INT          NOT NULL REFERENCES product(product_id) ON DELETE CASCADE,
  customer_id    UUID         NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
  reviewer_name  VARCHAR(100) NOT NULL DEFAULT '',   -- filled by trigger, so the customers table stays private
  rating         INT          NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment        VARCHAR(1000),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (product_id, customer_id)
);

-- Indexes for the columns we filter and join on most
CREATE INDEX idx_product_category ON product(category_id);
CREATE INDEX idx_orders_customer  ON orders(customer_id);
CREATE INDEX idx_items_order      ON order_items(order_id);
CREATE INDEX idx_reviews_product  ON reviews(product_id);

-- Average rating per product. security_invoker = true makes the view obey the
-- RLS rules of the person asking, instead of the view owner's rights.
CREATE VIEW product_rating_summary WITH (security_invoker = true) AS
SELECT product_id,
       ROUND(AVG(rating)::numeric, 1) AS avg_rating,
       COUNT(*)::int                 AS review_count
FROM reviews
GROUP BY product_id;


-- =====================================================================
-- 2. HELPER FUNCTIONS AND TRIGGERS
-- =====================================================================

-- Is the logged-in user an admin? SECURITY DEFINER lets it read customers
-- even though customers is protected by RLS (it only returns true/false).
CREATE FUNCTION is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE((SELECT is_admin FROM customers WHERE customer_id = auth.uid()), false);
$$;

-- When someone registers with Supabase Auth, create their customers row.
-- The full name and phone come from the sign-up form (options.data in signUp).
CREATE FUNCTION handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO customers (customer_id, full_name, email, phone)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    NEW.email,
    NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), '')
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Before an order item is saved:
--   * take the REAL price from the product table (the browser's price is ignored)
--   * make sure there is enough stock, then reduce the stock
CREATE FUNCTION order_item_before_insert()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  p product%ROWTYPE;
BEGIN
  SELECT * INTO p FROM product WHERE product_id = NEW.product_id FOR UPDATE;  -- lock the row
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product % does not exist', NEW.product_id;
  END IF;
  IF p.stock < NEW.quantity THEN
    RAISE EXCEPTION 'Not enough stock for "%": only % left', p.name, p.stock;
  END IF;
  NEW.unit_price := p.price;
  UPDATE product SET stock = stock - NEW.quantity WHERE product_id = NEW.product_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_order_item_before_insert
  BEFORE INSERT ON order_items
  FOR EACH ROW EXECUTE FUNCTION order_item_before_insert();

-- After items are added, recalculate the order total from its items,
-- so a customer can never set their own total.
CREATE FUNCTION recalc_order_total()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE orders
  SET total = (SELECT COALESCE(SUM(quantity * unit_price), 0) FROM order_items WHERE order_id = NEW.order_id)
  WHERE order_id = NEW.order_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_recalc_order_total
  AFTER INSERT ON order_items
  FOR EACH ROW EXECUTE FUNCTION recalc_order_total();

-- Order status rules:
--   * a customer may only change their own order from Pending to Cancelled
--   * an admin may move an order through any status
--   * cancelling an order puts its items back into stock
CREATE FUNCTION order_status_changed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF NOT is_admin() AND auth.uid() IS NOT NULL THEN
    IF NOT (OLD.status = 'Pending' AND NEW.status = 'Cancelled') THEN
      RAISE EXCEPTION 'You can only cancel an order while it is Pending';
    END IF;
  END IF;
  IF OLD.status = 'Cancelled' THEN
    RAISE EXCEPTION 'A cancelled order cannot be reopened';
  END IF;
  IF NEW.status = 'Cancelled' THEN
    UPDATE product p SET stock = p.stock + oi.quantity
    FROM order_items oi
    WHERE oi.order_id = NEW.order_id AND oi.product_id = p.product_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_order_status_changed
  BEFORE UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION order_status_changed();

-- Reviews: store the reviewer's name, keep the timestamps honest,
-- and never let a review be moved to another customer or product.
CREATE FUNCTION review_before_write()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT full_name INTO NEW.reviewer_name FROM customers WHERE customer_id = NEW.customer_id;
    NEW.created_at := now();
  ELSE
    NEW.customer_id   := OLD.customer_id;
    NEW.product_id    := OLD.product_id;
    NEW.reviewer_name := OLD.reviewer_name;
    NEW.created_at    := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_review_before_write
  BEFORE INSERT OR UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION review_before_write();


-- =====================================================================
-- 3. ROW LEVEL SECURITY
--    With RLS on, the public anon key can only do what a policy allows.
--    auth.uid() = the id of the logged-in user (NULL for visitors).
-- =====================================================================
ALTER TABLE category    ENABLE ROW LEVEL SECURITY;
ALTER TABLE product     ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers   ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews     ENABLE ROW LEVEL SECURITY;

-- ---- category & product: everyone can read, only admins can change ----
CREATE POLICY "Anyone can view categories" ON category FOR SELECT USING (true);
CREATE POLICY "Admins manage categories"   ON category FOR ALL TO authenticated
  USING (is_admin()) WITH CHECK (is_admin());

CREATE POLICY "Anyone can view products"   ON product FOR SELECT USING (true);
CREATE POLICY "Admins add products"        ON product FOR INSERT TO authenticated WITH CHECK (is_admin());
CREATE POLICY "Admins update products"     ON product FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "Admins delete products"     ON product FOR DELETE TO authenticated USING (is_admin());

-- ---- customers: private. You see and edit only your own profile ----
-- (No INSERT policy: rows are created only by the sign-up trigger.)
CREATE POLICY "Customers view own profile" ON customers FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR is_admin());
CREATE POLICY "Customers update own profile" ON customers FOR UPDATE TO authenticated
  USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());
-- Column-level permission: customers may edit their name and phone, never is_admin or email.
REVOKE UPDATE ON customers FROM anon, authenticated;
GRANT  UPDATE (full_name, phone) ON customers TO authenticated;

-- ---- orders: you can create and see only your own orders ----
CREATE POLICY "Customers view own orders" ON orders FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR is_admin());
CREATE POLICY "Customers create own orders" ON orders FOR INSERT TO authenticated
  WITH CHECK (customer_id = auth.uid() AND status = 'Pending' AND total = 0);
CREATE POLICY "Customers cancel own orders, admins update" ON orders FOR UPDATE TO authenticated
  USING (customer_id = auth.uid() OR is_admin())
  WITH CHECK (customer_id = auth.uid() OR is_admin());
-- Only the status column can be changed from the website (the trigger checks the rules).
REVOKE UPDATE ON orders FROM anon, authenticated;
GRANT  UPDATE (status) ON orders TO authenticated;
-- A customer may delete an order only if it is still empty (used to clean up a failed checkout).
CREATE POLICY "Customers delete own empty orders" ON orders FOR DELETE TO authenticated
  USING (customer_id = auth.uid() AND status = 'Pending'
         AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.order_id));

-- ---- order_items: only inside your own Pending order ----
CREATE POLICY "Customers view own order items" ON order_items FOR SELECT TO authenticated
  USING (is_admin() OR EXISTS (SELECT 1 FROM orders o
                               WHERE o.order_id = order_items.order_id AND o.customer_id = auth.uid()));
CREATE POLICY "Customers add items to own pending order" ON order_items FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM orders o
                      WHERE o.order_id = order_items.order_id
                        AND o.customer_id = auth.uid()
                        AND o.status = 'Pending'));
-- (No UPDATE or DELETE policy: items cannot be changed after checkout.)

-- ---- reviews: public to read, you manage only your own ----
CREATE POLICY "Anyone can read reviews" ON reviews FOR SELECT USING (true);
CREATE POLICY "Customers write own reviews" ON reviews FOR INSERT TO authenticated
  WITH CHECK (customer_id = auth.uid());
CREATE POLICY "Customers edit own reviews" ON reviews FOR UPDATE TO authenticated
  USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());
CREATE POLICY "Customers delete own reviews, admins moderate" ON reviews FOR DELETE TO authenticated
  USING (customer_id = auth.uid() OR is_admin());
-- customer_id is a UUID, not a name or email, so public reviews do not expose private data.


-- =====================================================================
-- 4. SMART SEARCH AND ANALYTICS FUNCTIONS
--    Called from JavaScript with supabaseClient.rpc("function_name", {...}),
--    which is the REST endpoint POST /rest/v1/rpc/function_name.
-- =====================================================================

-- Smart search: several keywords + category + price range + in-stock + minimum rating.
-- Every keyword must appear in the name, description, materials, artisan or category.
-- Results are ranked by relevance (keyword found in the NAME counts more).
CREATE FUNCTION search_products(
  keywords     text    DEFAULT '',
  cat_id       int     DEFAULT NULL,
  min_price    numeric DEFAULT NULL,
  max_price    numeric DEFAULT NULL,
  in_stock     boolean DEFAULT false,
  min_rating   numeric DEFAULT NULL,
  sort_by      text    DEFAULT 'relevance'
)
RETURNS TABLE (
  product_id int, name varchar, description text, price numeric, stock int,
  artisan varchar, materials varchar, image_url text, category_id int,
  category_name varchar, avg_rating numeric, review_count int, relevance int
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  WITH words AS (
    SELECT DISTINCT w FROM regexp_split_to_table(lower(trim(COALESCE(keywords, ''))), '\s+') AS w
    WHERE length(w) >= 2
  ),
  base AS (
    SELECT p.*, c.category_name,
           COALESCE(r.avg_rating, 0) AS avg_rating,
           COALESCE(r.review_count, 0) AS review_count,
           lower(p.name || ' ' || p.description || ' ' || COALESCE(p.materials, '') || ' ' ||
                 p.artisan || ' ' || c.category_name) AS haystack
    FROM product p
    JOIN category c ON c.category_id = p.category_id
    LEFT JOIN product_rating_summary r ON r.product_id = p.product_id
    WHERE (cat_id    IS NULL OR p.category_id = cat_id)
      AND (min_price IS NULL OR p.price >= min_price)
      AND (max_price IS NULL OR p.price <= max_price)
      AND (NOT in_stock OR p.stock > 0)
      AND (min_rating IS NULL OR COALESCE(r.avg_rating, 0) >= min_rating)
  )
  SELECT b.product_id, b.name, b.description, b.price, b.stock, b.artisan, b.materials,
         b.image_url, b.category_id, b.category_name, b.avg_rating, b.review_count,
         COALESCE((SELECT SUM(CASE WHEN lower(b.name) LIKE '%' || w || '%' THEN 3 ELSE 1 END)
                   FROM words), 0)::int AS relevance
  FROM base b
  WHERE NOT EXISTS (SELECT 1 FROM words WHERE b.haystack NOT LIKE '%' || w || '%')
  ORDER BY
    CASE WHEN sort_by = 'price_asc'  THEN b.price END ASC,
    CASE WHEN sort_by = 'price_desc' THEN b.price END DESC,
    CASE WHEN sort_by = 'rating'     THEN b.avg_rating END DESC,
    relevance DESC, b.name;
$$;

-- Analytics: only admins may call these (they read all orders).
CREATE FUNCTION dashboard_summary()
RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN json_build_object(
    'total_products',  (SELECT COUNT(*) FROM product),
    'total_customers', (SELECT COUNT(*) FROM customers),
    'total_orders',    (SELECT COUNT(*) FROM orders WHERE status <> 'Cancelled'),
    'total_sales',     (SELECT COALESCE(SUM(total), 0) FROM orders WHERE status <> 'Cancelled'),
    'avg_order_value', (SELECT COALESCE(ROUND(AVG(total), 2), 0) FROM orders WHERE status <> 'Cancelled'),
    'low_stock',       (SELECT COUNT(*) FROM product WHERE stock <= 5),
    'total_reviews',   (SELECT COUNT(*) FROM reviews),
    'avg_rating',      (SELECT COALESCE(ROUND(AVG(rating)::numeric, 2), 0) FROM reviews)
  );
END;
$$;

CREATE FUNCTION top_products(limit_count int DEFAULT 5)
RETURNS TABLE (product_id int, name varchar, units_sold bigint, revenue numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY
    SELECT p.product_id, p.name, SUM(oi.quantity)::bigint, SUM(oi.quantity * oi.unit_price)
    FROM order_items oi
    JOIN orders  o ON o.order_id = oi.order_id AND o.status <> 'Cancelled'
    JOIN product p ON p.product_id = oi.product_id
    GROUP BY p.product_id, p.name
    ORDER BY 3 DESC, 4 DESC
    LIMIT limit_count;
END;
$$;

CREATE FUNCTION sales_by_category()
RETURNS TABLE (category_name varchar, orders_count bigint, units_sold bigint, revenue numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY
    SELECT c.category_name,
           COUNT(DISTINCT s.order_id)::bigint,
           COALESCE(SUM(s.quantity), 0)::bigint,
           COALESCE(SUM(s.quantity * s.unit_price), 0)
    FROM category c
    LEFT JOIN (
      SELECT p.category_id, oi.order_id, oi.quantity, oi.unit_price
      FROM order_items oi
      JOIN orders  o ON o.order_id = oi.order_id AND o.status <> 'Cancelled'
      JOIN product p ON p.product_id = oi.product_id
    ) s ON s.category_id = c.category_id
    GROUP BY c.category_name
    ORDER BY 4 DESC;
END;
$$;

CREATE FUNCTION sales_by_day(days int DEFAULT 30)
RETURNS TABLE (day date, orders_count bigint, revenue numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY
    SELECT d::date,
           COUNT(o.order_id)::bigint,
           COALESCE(SUM(o.total), 0)
    FROM generate_series(current_date - (days - 1), current_date, interval '1 day') AS d
    LEFT JOIN orders o ON o.order_date::date = d::date AND o.status <> 'Cancelled'
    GROUP BY d
    ORDER BY d;
END;
$$;

-- Only logged-in users may call the analytics functions (and the functions check is_admin()).
REVOKE EXECUTE ON FUNCTION dashboard_summary(), top_products(int), sales_by_category(), sales_by_day(int) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION dashboard_summary(), top_products(int), sales_by_category(), sales_by_day(int) TO authenticated;


-- =====================================================================
-- 5. SAMPLE DATA
-- =====================================================================

INSERT INTO category (category_name, description, image_url) VALUES
('Jewelry',     'Hand-forged rings, necklaces, earrings and bracelets.',   'images/categories/jewelry.svg'),
('Decorations', 'Pottery, macramé and woven pieces for the home.',          'images/categories/decorations.svg'),
('Candles',     'Small-batch soy and beeswax candles, poured by hand.',     'images/categories/candles.svg'),
('Accessories', 'Leather, crochet and embroidered everyday accessories.',   'images/categories/accessories.svg'),
('Gifts',       'Ready-to-give handmade sets and keepsakes.',               'images/categories/gifts.svg');

INSERT INTO product (category_id, name, description, price, stock, artisan, materials, image_url) VALUES
-- Jewelry (1)
(1, 'Silver Crescent Necklace',  'A delicate crescent moon pendant hand-cut from sterling silver on a fine 45 cm chain.', 185.00, 14, 'Layla Studio', 'sterling silver', 'images/products/crescent-necklace.svg'),
(1, 'Turquoise Drop Earrings',   'Hammered gold-plated hoops with natural turquoise drops. Lightweight for everyday wear.', 120.00, 22, 'Layla Studio', 'turquoise, gold-plated brass', 'images/products/turquoise-earrings.svg'),
(1, 'Hammered Copper Bangle',    'A solid copper bangle, hand-hammered for texture and finished with a protective wax.', 95.00, 3, 'Forge & Flame', 'copper', 'images/products/copper-bangle.svg'),
(1, 'Pearl Beaded Bracelet',     'Freshwater pearls strung on silk with a sterling silver clasp. Every pearl is unique.', 140.00, 18, 'Noor Beads', 'freshwater pearl, silk, sterling silver', 'images/products/pearl-bracelet.svg'),
(1, 'Gemstone Stacking Ring',    'A slim silver band set with a tiny rose quartz stone. Made to order in your size.', 110.00, 9, 'Forge & Flame', 'sterling silver, rose quartz', 'images/products/gemstone-ring.svg'),
-- Decorations (2)
(2, 'Macramé Wall Hanging',      'A 60 cm cotton macramé hanging with a driftwood rod, knotted by hand over two days.', 210.00, 6, 'Knot & Weave', 'cotton cord, driftwood', 'images/products/macrame-wall-hanging.svg'),
(2, 'Terracotta Bud Vase',       'Wheel-thrown terracotta vase with a speckled white glaze. Ideal for dried flowers.', 75.00, 25, 'Clay House', 'terracotta, glaze', 'images/products/terracotta-vase.svg'),
(2, 'Woven Palm Basket',         'A traditional Emirati khoos basket woven from palm leaves, perfect for storage.', 130.00, 4, 'Khoos Collective', 'palm leaf', 'images/products/palm-basket.svg'),
(2, 'Mosaic Glass Lantern',      'Hand-set coloured glass mosaic on a brass frame. Casts patterned light at night.', 245.00, 8, 'Clay House', 'glass, brass', 'images/products/mosaic-lantern.svg'),
(2, 'Hand-painted Ceramic Plate','A decorative 25 cm ceramic plate, hand-painted with a blue geometric pattern.', 160.00, 11, 'Clay House', 'ceramic, glaze', 'images/products/ceramic-plate.svg'),
-- Candles (3)
(3, 'Oud & Amber Soy Candle',    'A 200 g soy wax candle with oud and amber notes in a reusable amber glass jar. 45-hour burn.', 89.00, 30, 'Wick & Bloom', 'soy wax, cotton wick', 'images/products/oud-candle.svg'),
(3, 'Lavender Beeswax Pillar',   'A tall pillar of pure beeswax infused with lavender. Burns clean with a honey glow.', 70.00, 16, 'Wick & Bloom', 'beeswax, lavender oil', 'images/products/lavender-pillar.svg'),
(3, 'Rose Tealight Set (12)',    'Twelve rose-scented soy tealights in aluminium cups, packed in a kraft gift box.', 45.00, 40, 'Wick & Bloom', 'soy wax', 'images/products/rose-tealights.svg'),
(3, 'Twisted Taper Candles (Pair)','A pair of hand-twisted dinner tapers in sage green. Unscented, drip-free.', 55.00, 2, 'Glow Atelier', 'paraffin-free wax', 'images/products/taper-candles.svg'),
(3, 'Citrus Travel Tin Candle',  'A 100 g travel tin of orange and bergamot soy wax with a lid. 20-hour burn.', 39.00, 0, 'Glow Atelier', 'soy wax, tin', 'images/products/citrus-tin.svg'),
-- Accessories (4)
(4, 'Leather Card Wallet',       'A slim vegetable-tanned leather card wallet, hand-stitched with waxed thread.', 115.00, 20, 'Saddle Lane', 'vegetable-tanned leather', 'images/products/leather-wallet.svg'),
(4, 'Embroidered Canvas Tote',   'A heavy cotton canvas tote with hand-embroidered palm motifs and an inner pocket.', 95.00, 15, 'Thread & Needle', 'cotton canvas, embroidery thread', 'images/products/canvas-tote.svg'),
(4, 'Crochet Bucket Bag',        'A sturdy crochet bucket bag in natural raffia with a drawstring top.', 150.00, 5, 'Thread & Needle', 'raffia', 'images/products/crochet-bag.svg'),
(4, 'Hand-dyed Silk Scarf',      'A 90 × 90 cm silk scarf, hand-dyed with a shibori technique in indigo.', 175.00, 7, 'Indigo Room', 'silk, indigo dye', 'images/products/silk-scarf.svg'),
(4, 'Braided Leather Keychain',  'A braided leather keychain with a brass ring. Small, strong and made to last.', 35.00, 50, 'Saddle Lane', 'leather, brass', 'images/products/leather-keychain.svg'),
-- Gifts (5)
(5, 'Olive Oil Soap Gift Set',   'Three cold-process olive oil soaps (oud, rose, plain) wrapped in cotton.', 65.00, 28, 'Pure Bar', 'olive oil, essential oils', 'images/products/soap-set.svg'),
(5, 'Handbound Leather Journal', 'A refillable journal with a wrap-around leather cover and 160 pages of cotton paper.', 135.00, 12, 'Saddle Lane', 'leather, cotton paper', 'images/products/leather-journal.svg'),
(5, 'Stoneware Coffee Mug',      'A 350 ml wheel-thrown stoneware mug with a two-tone glaze. Dishwasher safe.', 80.00, 19, 'Clay House', 'stoneware', 'images/products/stoneware-mug.svg'),
(5, 'Resin Coaster Set (4)',     'Four round coasters made from resin with dried flowers set inside.', 99.00, 1, 'Bloom Resin', 'resin, dried flowers', 'images/products/resin-coasters.svg'),
(5, 'Self-care Gift Box',        'A gift box with a mini oud candle, a rose soap, a silk scrunchie and a handwritten card.', 199.00, 10, 'Hirfa Studio', 'mixed', 'images/products/gift-box.svg');

-- Sample customers for testing the dashboard and reviews.
-- (Real customers are created automatically by the sign-up trigger.)
INSERT INTO customers (customer_id, full_name, email, phone) VALUES
('11111111-1111-1111-1111-111111111111', 'Aisha Rahman',  'aisha.sample@example.com',  '+971501234501'),
('22222222-2222-2222-2222-222222222222', 'Omar Haddad',   'omar.sample@example.com',   '+971501234502'),
('33333333-3333-3333-3333-333333333333', 'Fatima Saeed',  'fatima.sample@example.com', '+971501234503'),
('44444444-4444-4444-4444-444444444444', 'Yousef Khalil', 'yousef.sample@example.com', '+971501234504'),
('55555555-5555-5555-5555-555555555555', 'Mariam Nasser', 'mariam.sample@example.com', '+971501234505');

-- Sample orders spread over the last two weeks (totals are filled in by the trigger).
INSERT INTO orders (customer_id, order_date, status, shipping_name, shipping_address, shipping_city, phone) VALUES
('11111111-1111-1111-1111-111111111111', now() - interval '13 days', 'Pending', 'Aisha Rahman',  'Villa 12, Al Rawda 2',        'Ajman',     '+971501234501'),
('22222222-2222-2222-2222-222222222222', now() - interval '12 days', 'Pending', 'Omar Haddad',   'Apt 804, Marina Gate',        'Dubai',     '+971501234502'),
('33333333-3333-3333-3333-333333333333', now() - interval '10 days', 'Pending', 'Fatima Saeed',  'Al Majaz 3, Building 7',      'Sharjah',   '+971501234503'),
('44444444-4444-4444-4444-444444444444', now() - interval '9 days',  'Pending', 'Yousef Khalil', 'Khalifa City A, Street 21',   'Abu Dhabi', '+971501234504'),
('55555555-5555-5555-5555-555555555555', now() - interval '8 days',  'Pending', 'Mariam Nasser', 'Al Nuaimiya 1, Villa 3',      'Ajman',     '+971501234505'),
('11111111-1111-1111-1111-111111111111', now() - interval '6 days',  'Pending', 'Aisha Rahman',  'Villa 12, Al Rawda 2',        'Ajman',     '+971501234501'),
('33333333-3333-3333-3333-333333333333', now() - interval '5 days',  'Pending', 'Fatima Saeed',  'Al Majaz 3, Building 7',      'Sharjah',   '+971501234503'),
('22222222-2222-2222-2222-222222222222', now() - interval '4 days',  'Pending', 'Omar Haddad',   'Apt 804, Marina Gate',        'Dubai',     '+971501234502'),
('44444444-4444-4444-4444-444444444444', now() - interval '3 days',  'Pending', 'Yousef Khalil', 'Khalifa City A, Street 21',   'Abu Dhabi', '+971501234504'),
('55555555-5555-5555-5555-555555555555', now() - interval '2 days',  'Pending', 'Mariam Nasser', 'Al Nuaimiya 1, Villa 3',      'Ajman',     '+971501234505'),
('11111111-1111-1111-1111-111111111111', now() - interval '1 day',   'Pending', 'Aisha Rahman',  'Villa 12, Al Rawda 2',        'Ajman',     '+971501234501'),
('33333333-3333-3333-3333-333333333333', now(),                      'Pending', 'Fatima Saeed',  'Al Majaz 3, Building 7',      'Sharjah',   '+971501234503');

-- Items (unit_price is copied from product, and stock is reduced, by the trigger).
INSERT INTO order_items (order_id, product_id, quantity) VALUES
(1, 1, 1), (1, 11, 2),
(2, 16, 1), (2, 20, 2),
(3, 6, 1), (3, 13, 2), (3, 7, 1),
(4, 9, 1), (4, 23, 2),
(5, 2, 1), (5, 4, 1),
(6, 25, 1), (6, 11, 1),
(7, 21, 2), (7, 17, 1),
(8, 22, 1), (8, 1, 1),
(9, 19, 1), (9, 12, 2),
(10, 11, 3), (10, 23, 1),
(11, 5, 1), (11, 2, 1), (11, 13, 1),
(12, 10, 1), (12, 21, 1);

-- Move the sample orders to realistic statuses (one is cancelled, so its stock is returned).
UPDATE orders SET status = 'Delivered'  WHERE order_id IN (1, 2, 3, 4, 5, 6);
UPDATE orders SET status = 'Shipped'    WHERE order_id IN (7, 8);
UPDATE orders SET status = 'Processing' WHERE order_id IN (9, 11);
UPDATE orders SET status = 'Cancelled'  WHERE order_id = 10;

INSERT INTO reviews (product_id, customer_id, rating, comment) VALUES
(1,  '11111111-1111-1111-1111-111111111111', 5, 'Even prettier in person. The chain is fine but strong.'),
(1,  '22222222-2222-2222-2222-222222222222', 4, 'Bought it as a gift and she loved it. Delivery took 4 days.'),
(11, '11111111-1111-1111-1111-111111111111', 5, 'The oud scent fills the whole room without being too strong.'),
(11, '55555555-5555-5555-5555-555555555555', 5, 'My third one already. Long, even burn.'),
(16, '22222222-2222-2222-2222-222222222222', 4, 'Beautiful stitching. A bit stiff at first but softening nicely.'),
(6,  '33333333-3333-3333-3333-333333333333', 5, 'Exactly like the picture, and very well made.'),
(13, '33333333-3333-3333-3333-333333333333', 3, 'Lovely smell but they burn faster than I expected.'),
(7,  '33333333-3333-3333-3333-333333333333', 4, 'Small but charming. The glaze is gorgeous.'),
(9,  '44444444-4444-4444-4444-444444444444', 5, 'Stunning at night. Arrived very well packed.'),
(23, '44444444-4444-4444-4444-444444444444', 4, 'Good size, keeps coffee warm. Colours vary a little.'),
(2,  '55555555-5555-5555-5555-555555555555', 5, 'Light and comfortable, I wear them every day.'),
(4,  '55555555-5555-5555-5555-555555555555', 4, 'Pearls are lovely. The clasp is a little small.'),
(25, '11111111-1111-1111-1111-111111111111', 5, 'Perfect birthday gift, the handwritten card was a sweet touch.'),
(21, '33333333-3333-3333-3333-333333333333', 5, 'Gentle on skin and smells amazing.'),
(17, '33333333-3333-3333-3333-333333333333', 4, 'Strong canvas and the embroidery is neat.'),
(22, '22222222-2222-2222-2222-222222222222', 5, 'The paper takes fountain pen ink beautifully.'),
(19, '44444444-4444-4444-4444-444444444444', 4, 'Gorgeous colour. Hand wash only, as expected.'),
(5,  '11111111-1111-1111-1111-111111111111', 3, 'Pretty ring, but the stone is smaller than I imagined.'),
(10, '33333333-3333-3333-3333-333333333333', 5, 'Hangs in my living room and everyone asks about it.'),
(12, '44444444-4444-4444-4444-444444444444', 4, 'Clean burn and a calming scent.');

-- =====================================================================
-- AFTER RUNNING: make yourself an admin
--   1. Register on the website with your own email.
--   2. Run:  UPDATE customers SET is_admin = true WHERE email = 'YOUR_EMAIL';
-- =====================================================================
