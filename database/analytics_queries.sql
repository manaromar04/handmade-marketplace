-- =====================================================================
-- Hirfa — analytics queries (Part G)
-- Run these in Supabase: SQL Editor → + New query → paste one query → Run.
-- The website's dashboard (dashboard.html) shows the same figures, using the
-- functions dashboard_summary(), sales_by_day(), sales_by_category() and top_products().
-- Cancelled orders are not counted as sales.
-- =====================================================================

-- 1. Totals: products, orders, sales, average order value
SELECT
  (SELECT COUNT(*) FROM product)                                         AS total_products,
  (SELECT COUNT(*) FROM orders WHERE status <> 'Cancelled')              AS total_orders,
  (SELECT SUM(total) FROM orders WHERE status <> 'Cancelled')            AS total_sales_aed,
  (SELECT ROUND(AVG(total), 2) FROM orders WHERE status <> 'Cancelled')  AS avg_order_value_aed;

-- 2. Most popular products (units sold)
SELECT p.name,
       SUM(oi.quantity)                 AS units_sold,
       SUM(oi.quantity * oi.unit_price) AS revenue_aed
FROM order_items oi
JOIN orders  o ON o.order_id = oi.order_id AND o.status <> 'Cancelled'
JOIN product p ON p.product_id = oi.product_id
GROUP BY p.name
ORDER BY units_sold DESC, revenue_aed DESC
LIMIT 5;

-- 3. Products with low stock (5 or fewer)
SELECT name, stock
FROM product
WHERE stock <= 5
ORDER BY stock, name;

-- 4. Revenue by category
SELECT c.category_name,
       COUNT(DISTINCT o.order_id)            AS orders,
       SUM(oi.quantity)                      AS units_sold,
       SUM(oi.quantity * oi.unit_price)      AS revenue_aed
FROM order_items oi
JOIN orders   o ON o.order_id = oi.order_id AND o.status <> 'Cancelled'
JOIN product  p ON p.product_id = oi.product_id
JOIN category c ON c.category_id = p.category_id
GROUP BY c.category_name
ORDER BY revenue_aed DESC;

-- 5. Sales per day
SELECT order_date::date AS day, COUNT(*) AS orders, SUM(total) AS revenue_aed
FROM orders
WHERE status <> 'Cancelled'
GROUP BY order_date::date
ORDER BY day;

-- 6. Best rated products (from the reviews feature)
SELECT p.name, r.avg_rating, r.review_count
FROM product_rating_summary r
JOIN product p ON p.product_id = r.product_id
ORDER BY r.avg_rating DESC, r.review_count DESC
LIMIT 5;

-- 7. Orders by status
SELECT status, COUNT(*) AS orders
FROM orders
GROUP BY status
ORDER BY orders DESC;
