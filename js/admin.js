// Hirfa — admin.js
// Admin page (admins only). Demonstrates all four operations on the database:
//   SELECT  products, orders, reviews
//   INSERT  a new product
//   UPDATE  a product's price/stock, an order's status
//   DELETE  a product, a review
// The browser check (requireAdmin) only hides the page; RLS policies in the
// database are what actually stop non-admins from making these changes.

let categoriesList = [];

// ---------- Tabs ----------
document.querySelectorAll("#tabs button").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b === btn));
    ["products", "orders", "reviews"].forEach(t =>
      document.getElementById("tab-" + t).classList.toggle("hidden", t !== btn.dataset.tab));
    if (btn.dataset.tab === "orders") loadOrders();
    if (btn.dataset.tab === "reviews") loadReviews();
  });
});

// ---------- Products ----------
async function loadProducts() {
  const { data, error } = await supabaseClient
    .from("product")
    .select("product_id, name, price, stock, image_url, category(category_name)")
    .order("product_id");
  const rows = document.getElementById("product-rows");
  if (error) { rows.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; return; }

  rows.innerHTML = data.map(p => `
    <tr>
      <td><img src="${esc(p.image_url || "images/logo.svg")}" alt=""></td>
      <td><a href="product-detail.html?id=${p.product_id}">${esc(p.name)}</a></td>
      <td>${esc(p.category.category_name)}</td>
      <td><input type="number" id="price-${p.product_id}" value="${p.price}" min="1" step="0.01" aria-label="Price"></td>
      <td><input type="number" id="stock-${p.product_id}" value="${p.stock}" min="0" step="1" aria-label="Stock"
                 style="${p.stock <= 5 ? "border-color:#e0a84f" : ""}"></td>
      <td class="actions">
        <button class="btn btn-sm" onclick="updateProduct(${p.product_id})">Save</button>
        <button class="btn btn-sm btn-danger" onclick="deleteProduct(${p.product_id}, '${esc(p.name).replace(/'/g, "\\'")}')">Delete</button>
      </td>
    </tr>`).join("");

  // Image choices for the "Add a product" form (the images already in the project)
  const images = [...new Set(data.map(p => p.image_url).filter(Boolean))].sort();
  document.getElementById("np-image").innerHTML =
    images.map(src => `<option value="${esc(src)}">${esc(src.split("/").pop())}</option>`).join("");
}

// UPDATE product SET price = ?, stock = ? WHERE product_id = ?
async function updateProduct(id) {
  const price = Number(document.getElementById("price-" + id).value);
  const stock = parseInt(document.getElementById("stock-" + id).value, 10);
  if (!(price > 0) || !(stock >= 0)) { showToast("Price must be above 0 and stock 0 or more"); return; }

  const { data, error } = await supabaseClient
    .from("product")
    .update({ price, stock })
    .eq("product_id", id)
    .select(); // returns the updated rows, so we can check one was changed
  if (error) { showToast("Update failed: " + error.message); return; }
  if (!data.length) { showToast("Not allowed: RLS blocked the update"); return; }
  showToast(`Saved: ${data[0].name}`);
}

// DELETE FROM product WHERE product_id = ?
async function deleteProduct(id, name) {
  if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
  const { error } = await supabaseClient.from("product").delete().eq("product_id", id);
  if (error) {
    // 23503 = foreign key violation: the product appears in existing orders
    showToast(error.code === "23503"
      ? "This product is in past orders, so it can't be deleted. Set its stock to 0 instead."
      : "Delete failed: " + error.message);
    return;
  }
  showToast(`Deleted ${name}`);
  loadProducts();
}

// INSERT INTO product (...) VALUES (...)
document.getElementById("add-product-form").addEventListener("submit", async e => {
  e.preventDefault();
  const message = document.getElementById("add-message");
  const product = {
    name: document.getElementById("np-name").value.trim(),
    category_id: Number(document.getElementById("np-category").value),
    price: Number(document.getElementById("np-price").value),
    stock: parseInt(document.getElementById("np-stock").value, 10),
    artisan: document.getElementById("np-artisan").value.trim(),
    materials: document.getElementById("np-materials").value.trim() || null,
    image_url: document.getElementById("np-image").value,
    description: document.getElementById("np-description").value.trim(),
  };
  if (!product.name || !product.artisan || !product.description) return showAlert(message, "Name, maker and description are required.");
  if (!(product.price > 0)) return showAlert(message, "The price must be more than 0.");
  if (!(product.stock >= 0)) return showAlert(message, "Stock must be 0 or more.");

  const { error } = await supabaseClient.from("product").insert(product);
  if (error) { showAlert(message, error.message); return; }
  showAlert(message, `Added "${product.name}".`, "ok");
  e.target.reset();
  loadProducts();
});

// ---------- Orders ----------
const STATUSES = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled"];

async function loadOrders() {
  const rows = document.getElementById("order-rows");
  rows.innerHTML = `<tr><td colspan="7" class="loading">Loading…</td></tr>`;
  // Admins can SELECT every order (RLS: is_admin())
  const { data, error } = await supabaseClient
    .from("orders")
    .select("order_id, order_date, status, total, shipping_name, shipping_city, order_items(quantity)")
    .order("order_date", { ascending: false });
  if (error) { rows.innerHTML = `<tr><td colspan="7">${esc(error.message)}</td></tr>`; return; }

  rows.innerHTML = data.map(o => `
    <tr>
      <td>#${o.order_id}</td>
      <td>${new Date(o.order_date).toLocaleDateString("en-GB")}</td>
      <td>${esc(o.shipping_name)}</td>
      <td>${esc(o.shipping_city)}</td>
      <td>${o.order_items.reduce((s, i) => s + i.quantity, 0)}</td>
      <td>${formatAED(o.total)}</td>
      <td>
        <select onchange="updateStatus(${o.order_id}, this)" ${o.status === "Cancelled" ? "disabled" : ""} aria-label="Status">
          ${STATUSES.map(s => `<option ${s === o.status ? "selected" : ""}>${s}</option>`).join("")}
        </select>
      </td>
    </tr>`).join("");
}

// UPDATE orders SET status = ? WHERE order_id = ?
async function updateStatus(orderId, select) {
  const status = select.value;
  if (status === "Cancelled" && !confirm(`Cancel order #${orderId}? Its items will go back into stock.`)) {
    loadOrders();
    return;
  }
  const { error } = await supabaseClient.from("orders").update({ status }).eq("order_id", orderId);
  if (error) { showToast("Update failed: " + error.message); loadOrders(); return; }
  showToast(`Order #${orderId} is now ${status}`);
  if (status === "Cancelled") { loadOrders(); loadProducts(); }
}

// ---------- Reviews ----------
async function loadReviews() {
  const rows = document.getElementById("review-rows");
  const { data, error } = await supabaseClient
    .from("reviews")
    .select("review_id, reviewer_name, rating, comment, created_at, product(name)")
    .order("created_at", { ascending: false });
  if (error) { rows.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; return; }
  rows.innerHTML = data.map(r => `
    <tr>
      <td>${esc(r.product.name)}</td>
      <td>${esc(r.reviewer_name)}</td>
      <td>${starsHtml(r.rating)}</td>
      <td style="max-width:320px">${esc(r.comment || "")}</td>
      <td>${new Date(r.created_at).toLocaleDateString("en-GB")}</td>
      <td><button class="btn btn-sm btn-danger" onclick="deleteReview(${r.review_id})">Delete</button></td>
    </tr>`).join("");
}

// DELETE FROM reviews WHERE review_id = ? (admins can moderate any review)
async function deleteReview(id) {
  if (!confirm("Delete this review?")) return;
  const { error } = await supabaseClient.from("reviews").delete().eq("review_id", id);
  if (error) { showToast(error.message); return; }
  showToast("Review deleted");
  loadReviews();
}

(async function init() {
  const admin = await requireAdmin();
  if (!admin) return;
  const { data } = await supabaseClient.from("category").select("category_id, category_name").order("category_id");
  categoriesList = data || [];
  document.getElementById("np-category").innerHTML =
    categoriesList.map(c => `<option value="${c.category_id}">${esc(c.category_name)}</option>`).join("");
  loadProducts();
})();
