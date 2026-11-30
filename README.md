# Hirfa — Handmade Products Marketplace

**حِرفة ("craft")** is an online marketplace for handmade products from independent UAE makers: jewelry, decorations, candles, accessories and gifts. It is a database-driven web application built with HTML, CSS and JavaScript, using Supabase for the database, authentication and REST API, and published with GitHub Pages.

| | |
|---|---|
| **Course** | INT424 — Final Project (Project 3: Handmade Products Marketplace) |
| **Student** | Manar Omar — 202311439 |
| **University** | Ajman University |
| **Live website (GitHub Pages)** | https://manaromar04.github.io/handmade-marketplace/ |
| **GitHub repository** | https://github.com/manaromar04/handmade-marketplace |

---

## Project description

Many handmade sellers in the UAE sell through social media messages, with no catalogue, no stock information and no reviews. Hirfa gives them a real shop. Customers can browse products by category, search in everyday language ("silver jewelry under 200 in stock"), register, add products to a cart, check out, track and cancel their orders, and rate and review what they bought. Admins can manage products, orders and reviews, and follow sales on an analytics dashboard.

**All product, order and review information comes from the Supabase database.** Nothing is hard-coded in the pages.

## Main features

**Required features (Project 3)**
1. Products displayed dynamically from Supabase (`product` joined with `category`)
2. Products organised into 5 categories
3. Search by name (`ILIKE`) and filter by category, both done by the database
4. Sort by price (low to high / high to low), name or newest
5. Product details page with price, description, materials, maker and live stock
6. Registration and login with Supabase Auth
7. Shopping cart saved in `localStorage` (quantities limited by stock)
8. Checkout with form validation
9. Orders saved in `orders` and purchased products in `order_items`, followed by an order confirmation page

**Additional feature (Project 3): product reviews and ratings**
- Logged-in customers can rate (1–5 stars) and review a product, then **edit** or **delete** their own review
- One review per customer per product (`UNIQUE` constraint)
- Average ratings shown on product cards, the detail page, the home page ("Top rated") and the dashboard

**Smart search (Part F)**: `search.html`
- Plain-language box that understands keywords, categories, price ranges ("under 150", "between 40 and 90", "over 100"), "in stock" and "4 stars"
- Manual filters: keywords, category, min/max price, in stock only, minimum rating, sorting
- Runs in the database as the SQL function `search_products()`: **every** keyword must match (name, description, materials, maker or category), and results are ranked by a relevance score

**Analytics dashboard (Part G)**: `dashboard.html` (admins only)
- Total sales, orders, average order value, products, customers, reviews, average rating, low-stock count
- Charts: sales per day, revenue by category, most popular products (Chart.js)
- Tables: low-stock products and best-rated products

**More features**
- **My account:** order history, cancel a pending order (stock is returned automatically), edit profile, my reviews
- **Admin panel:** add, edit (price/stock) and delete products, update order status, moderate reviews
- **Responsive design** for desktop, tablet and mobile, with a mobile menu

## Technologies used

| Technology | Used for |
|---|---|
| HTML5 | 13 pages and their forms |
| CSS3 | One responsive stylesheet (`css/style.css`), mobile-first, CSS grid |
| JavaScript | All application logic (`js/`), no frameworks |
| Supabase (PostgreSQL) | Database: 6 tables, view, triggers, functions |
| Supabase Auth | Registration, login, sessions |
| Supabase REST API | Every read and write (`supabase-js` → PostgREST), including RPC calls |
| Row Level Security | Access rules for every table |
| Chart.js | Dashboard charts |
| GitHub / GitHub Pages | Version control and hosting |

## Database structure

![ERD](database/erd.png)

| Table | Purpose | Key relationships |
|---|---|---|
| `category` | Product categories | 1 category → many products |
| `product` | Handmade products (price, stock, maker, materials, image) | FK `category_id` → category |
| `customers` | Customer profiles (created automatically at sign-up) | PK `customer_id` = Supabase Auth user id |
| `orders` | One row per checkout (status, total, delivery details) | FK `customer_id` → customers |
| `order_items` | Products inside each order (quantity, unit price) | FK `order_id` → orders, FK `product_id` → product |
| `reviews` | Ratings and comments (additional feature) | FK `product_id` → product, FK `customer_id` → customers |

**The database does the important work:**
- **Triggers:** create the customer profile at sign-up; copy the real price into each order item; check and reduce stock; calculate the order total; return stock when an order is cancelled; fill in the reviewer's name.
- **Constraints:** primary and foreign keys, `NOT NULL`, `CHECK` (price > 0, stock ≥ 0, quantity 1–20, rating 1–5, valid statuses) and `UNIQUE`.
- **RLS policies** on all six tables. See [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md).

## REST API operations (Part E)

| Operation | Where in the app | Table |
|---|---|---|
| **SELECT** | Shop, home, product details, my orders, admin, dashboard | `product`, `category`, `reviews`, `orders`, `order_items`, `customers` |
| **INSERT** | Checkout (order + items), write a review, admin "Add product", sign-up trigger | `orders`, `order_items`, `reviews`, `product`, `customers` |
| **UPDATE** | Cancel order, edit profile, edit review, admin price/stock and order status | `orders`, `customers`, `reviews`, `product` |
| **DELETE** | Delete own review, admin delete product / moderate review, remove an empty order after a failed checkout | `reviews`, `product`, `orders` |
| **RPC** | Smart search, analytics | `search_products()`, `dashboard_summary()`, `sales_by_day()`, `sales_by_category()`, `top_products()` |

`database/api_tests.sh` has `curl` commands that call the same REST endpoints directly, including requests that RLS must block.

## Project structure

```
handmade-marketplace/
├── index.html              Home: categories, top rated, new products
├── products.html           Shop: search, category filter, sort
├── search.html             Smart search
├── product-detail.html     Product details + reviews
├── cart.html               Cart (localStorage)
├── checkout.html           Checkout
├── order-confirmation.html Order confirmation
├── account.html            My orders, profile, my reviews
├── login.html / register.html
├── admin.html              Admin: products, orders, reviews
├── dashboard.html          Analytics dashboard
├── about.html
├── css/style.css
├── js/
│   ├── supabase-client.js  Supabase client + shared helpers
│   ├── layout.js           Header and footer for every page
│   ├── auth.js             Login state, logout, page protection
│   ├── cart.js             Cart in localStorage
│   └── home.js, products.js, search.js, product-detail.js, cart-page.js, checkout.js,
│       order-confirmation.js, account.js, login.js, register.js, admin.js, dashboard.js
├── images/                 Logo, hero, category and product illustrations (SVG)
├── database/
│   ├── database.sql        Tables, triggers, RLS, functions, sample data
│   ├── analytics_queries.sql
│   ├── api_tests.sh        REST API tests with curl
│   └── erd.png / erd.svg / erd.dot
└── docs/
    └── SECURITY_REVIEW.md
```

## How to run the project

**1. Create the database**
1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → + New query**, paste everything from `database/database.sql` and click **Run**. This creates the tables, security rules, functions and sample data.
3. Go to **Authentication → Sign In / Providers → Email** and turn **off** "Confirm email" (for the demo).

**2. Connect the website**
1. In Supabase, open **Project Settings → API** and copy the **Project URL** and the **anon public** key.
2. Paste them into `js/supabase-client.js` (`SUPABASE_URL` and `SUPABASE_ANON_KEY`).
   **Never use the service-role key or the database password in this file.**

**3. Run it**
- **Locally:** open the folder in VS Code / Codespaces and start a local server (for example, the *Live Server* extension, or `python3 -m http.server 8000`), then open `http://localhost:8000`.
- **Online:** push to GitHub, then **Settings → Pages → Deploy from a branch → `main` / root → Save**.

**4. Make an admin account**
1. Register on the website with your own email.
2. In the SQL Editor, run:
   ```sql
   UPDATE customers SET is_admin = true WHERE email = 'your@email.com';
   ```
3. Log in again. The **Admin** and **Dashboard** links appear in the menu.

## Notes

- The makers, sample customers, orders and reviews are fictional test data. All product images are original illustrations made for this project.
- Payment is cash on delivery. No card details are collected.
