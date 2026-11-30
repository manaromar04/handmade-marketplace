# =====================================================================
# Hirfa — REST API tests with curl (Part E and the Security Review)
# Run in the Codespace terminal ONE BLOCK AT A TIME (copy, paste, Enter).
# Every request goes to the Supabase REST API (PostgREST) with the public anon key,
# exactly like the website does. -w prints the HTTP status code at the end.
# =====================================================================

# ---- 0. Save the project URL and anon key in two variables (run once) ----
URL="https://orybdocmjfodvyzobwcr.supabase.co/rest/v1"
KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9yeWJkb2NtamZvZHZ5em9id2NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMzQ0OTMsImV4cCI6MjExMTYxMDQ5M30.yd_yNwRFfcabygiTlQKQsczJSMa25pgNVBwcg3yyUQc"

# ---- 1. SELECT (GET): products with their category name (a JOIN) ----
curl -s "$URL/product?select=product_id,name,price,stock,category(category_name)&order=product_id.asc&limit=5" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -w "\nHTTP status: %{http_code}\n"

# ---- 2. SELECT with filters: candles (category 3) under AED 80, cheapest first ----
curl -s "$URL/product?select=name,price,stock&category_id=eq.3&price=lt.80&order=price.asc" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -w "\nHTTP status: %{http_code}\n"

# ---- 3. Smart search (POST to an RPC function): "silver", max AED 200, in stock ----
curl -s -X POST "$URL/rpc/search_products" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"keywords": "silver", "max_price": 200, "in_stock": true}' \
  -w "\nHTTP status: %{http_code}\n"

# ===== Security checks: the anon key alone must NOT be able to do these =====

# ---- 4. Read private customer data → expect [] (RLS hides every row) ----
curl -s "$URL/customers?select=*" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -w "\nHTTP status: %{http_code}\n"

# ---- 5. Read orders → expect [] ----
curl -s "$URL/orders?select=*" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -w "\nHTTP status: %{http_code}\n"

# ---- 6. INSERT a product → expect 401/403 "violates row-level security policy" ----
curl -s -X POST "$URL/product" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d '{"category_id": 1, "name": "Fake", "description": "x", "price": 1, "stock": 1, "artisan": "x"}' \
  -w "\nHTTP status: %{http_code}\n"

# ---- 7. UPDATE a price to AED 1 → expect [] (0 rows changed) ----
curl -s -X PATCH "$URL/product?product_id=eq.1" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d '{"price": 1}' \
  -w "\nHTTP status: %{http_code}\n"

# ---- 8. DELETE a product → expect [] (0 rows deleted) ----
curl -s -X DELETE "$URL/product?product_id=eq.20" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Prefer: return=representation" \
  -w "\nHTTP status: %{http_code}\n"

# ---- 9. Call an admin-only analytics function → expect "permission denied" ----
curl -s -X POST "$URL/rpc/dashboard_summary" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{}' \
  -w "\nHTTP status: %{http_code}\n"
