// Hirfa — supabase-client.js
// One shared Supabase client for every page, plus small helper functions.
//
// The anon (publishable) key is MEANT to be public: it only identifies the project.
// What protects the data is Row Level Security (RLS) in database/database.sql.
// Never put the service-role key or the database password in front-end code.

const SUPABASE_URL = "https://orybdocmjfodvyzobwcr.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9yeWJkb2NtamZvZHZ5em9id2NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMzQ0OTMsImV4cCI6MjExMTYxMDQ5M30.yd_yNwRFfcabygiTlQKQsczJSMa25pgNVBwcg3yyUQc";

// Named supabaseClient because the CDN library already uses the global name "supabase"
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---------- Helpers used on many pages ----------

// Format a number as a price, e.g. 185 -> "AED 185.00"
function formatAED(amount) {
  return "AED " + Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Escape text before putting it inside innerHTML, so text from the database
// (product names, review comments) can never run as HTML or JavaScript (XSS protection).
function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Read a value from the page URL, e.g. product-detail.html?id=3 -> getParam("id") = "3"
function getParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

// ★★★★☆ for a rating from 0 to 5
function starsHtml(rating, count) {
  const full = Math.round(Number(rating) || 0);
  const stars = "★".repeat(full) + "☆".repeat(5 - full);
  const label = count !== undefined ? `<small>(${count})</small>` : "";
  return `<span class="stars" title="${Number(rating || 0).toFixed(1)} out of 5">${stars}${label}</span>`;
}

// Stock label used on cards and the detail page
function stockTag(stock) {
  if (stock <= 0) return `<span class="tag out">Sold out</span>`;
  if (stock <= 5) return `<span class="tag low">Only ${stock} left</span>`;
  return "";
}

// Small pop-up message at the bottom of the screen
function showToast(message) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

// Show an error or success message inside a container
function showAlert(container, message, type = "error") {
  container.innerHTML = `<div class="alert alert-${type}">${esc(message)}</div>`;
}

// Products shown on the current page, by id (used by addToCartById in cart.js)
const productCache = {};

// Product card used on the home, shop and smart search pages
function productCardHtml(p, rating) {
  const category = p.category_name || (p.category ? p.category.category_name : "");
  const ratingHtml = rating && rating.review_count
    ? starsHtml(rating.avg_rating, rating.review_count)
    : `<span class="muted" style="font-size:.8rem">No reviews yet</span>`;
  const soldOut = p.stock <= 0;
  // Remember the product so the "Add" button can put it in the cart (see cart.js)
  productCache[p.product_id] = { product_id: p.product_id, name: p.name, price: Number(p.price), image_url: p.image_url, stock: p.stock };
  return `
    <article class="product-card">
      <a class="thumb" href="product-detail.html?id=${p.product_id}">
        <img src="${esc(p.image_url || "images/logo.svg")}" alt="${esc(p.name)}" loading="lazy">
        ${stockTag(p.stock)}
      </a>
      <div class="body">
        <span class="cat">${esc(category)}</span>
        <h3><a href="product-detail.html?id=${p.product_id}">${esc(p.name)}</a></h3>
        <span class="artisan">by ${esc(p.artisan)}</span>
        ${ratingHtml}
        <div class="row">
          <span class="price">${formatAED(p.price)}</span>
          <button class="btn btn-sm" ${soldOut ? "disabled" : ""} onclick="addToCartById(${p.product_id})">
            ${soldOut ? "Sold out" : "Add"}
          </button>
        </div>
      </div>
    </article>`;
}

// Load every product's average rating once, as a lookup { product_id: {avg_rating, review_count} }
// (SELECT on the product_rating_summary view)
async function loadRatings() {
  const { data, error } = await supabaseClient.from("product_rating_summary").select("*");
  if (error) { console.error(error); return {}; }
  const map = {};
  data.forEach(r => { map[r.product_id] = r; });
  return map;
}
