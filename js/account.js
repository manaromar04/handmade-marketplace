// Hirfa — account.js
// My account: my orders (cancel a pending order = UPDATE), my profile (UPDATE),
// and my reviews. RLS returns only the logged-in customer's own rows.

let accountUser = null;

async function loadOrders() {
  const list = document.getElementById("orders-list");

  // SELECT my orders with their items and products, newest first
  const { data: orders, error } = await supabaseClient
    .from("orders")
    .select("order_id, order_date, status, total, shipping_city, order_items(quantity, unit_price, product(product_id, name, image_url))")
    .eq("customer_id", accountUser.id)
    .order("order_date", { ascending: false });

  if (error) { showAlert(list, error.message); return; }
  if (orders.length === 0) {
    list.innerHTML = `<div class="card empty">You have no orders yet. <a href="products.html">Start shopping</a></div>`;
    return;
  }

  list.innerHTML = orders.map(o => `
    <div class="card order-card">
      <header>
        <div><b>Order #${o.order_id}</b><br><span class="muted" style="font-size:.85rem">${new Date(o.order_date).toLocaleDateString("en-GB")} · ${esc(o.shipping_city)}</span></div>
        <span class="status status-${esc(o.status)}">${esc(o.status)}</span>
      </header>
      ${o.order_items.map(i => `
        <div class="mini-item">
          <img src="${esc(i.product.image_url)}" alt="">
          <span>${i.quantity} × <a href="product-detail.html?id=${i.product.product_id}">${esc(i.product.name)}</a></span>
          <span>${formatAED(i.quantity * i.unit_price)}</span>
        </div>`).join("")}
      <div class="summary-line summary-total"><span>Total</span><span>${formatAED(o.total)}</span></div>
      ${o.status === "Pending" ? `<button class="btn btn-danger btn-sm" onclick="cancelOrder(${o.order_id})">Cancel order</button>` : ""}
    </div>`).join("");
}

// UPDATE orders SET status = 'Cancelled' — only allowed for your own Pending orders
// (the database trigger also puts the items back into stock)
async function cancelOrder(orderId) {
  if (!confirm(`Cancel order #${orderId}?`)) return;
  const { error } = await supabaseClient
    .from("orders")
    .update({ status: "Cancelled" })
    .eq("order_id", orderId);
  if (error) { showToast("Could not cancel: " + error.message); return; }
  showToast(`Order #${orderId} cancelled`);
  loadOrders();
}

async function loadProfile() {
  const profile = await getProfile();
  if (!profile) return;
  document.getElementById("account-email").textContent = profile.email;
  document.getElementById("p-name").value = profile.full_name;
  document.getElementById("p-phone").value = profile.phone || "";
}

// UPDATE customers SET full_name, phone — only your own row, only these two columns
document.getElementById("profile-form").addEventListener("submit", async e => {
  e.preventDefault();
  const message = document.getElementById("profile-message");
  const full_name = document.getElementById("p-name").value.trim();
  const phone = document.getElementById("p-phone").value.replace(/[\s-]/g, "");
  if (full_name.length < 3) { showAlert(message, "Please enter your full name."); return; }
  if (phone && !/^\+?[0-9]{7,15}$/.test(phone)) { showAlert(message, "Enter a valid phone number."); return; }

  const { error } = await supabaseClient
    .from("customers")
    .update({ full_name, phone: phone || null })
    .eq("customer_id", accountUser.id);
  if (error) { showAlert(message, error.message); return; }
  showAlert(message, "Profile saved.", "ok");
  updateNavForAuth();
});

async function loadMyReviews() {
  const box = document.getElementById("my-reviews");
  const { data, error } = await supabaseClient
    .from("reviews")
    .select("review_id, rating, comment, product(product_id, name)")
    .eq("customer_id", accountUser.id)
    .order("created_at", { ascending: false });
  if (error) { showAlert(box, error.message); return; }
  box.innerHTML = data.length
    ? data.map(r => `
        <div class="review">
          <a href="product-detail.html?id=${r.product.product_id}"><b>${esc(r.product.name)}</b></a><br>
          ${starsHtml(r.rating)}${r.comment ? `<p>${esc(r.comment)}</p>` : ""}
        </div>`).join("")
    : `<p class="muted">You haven't reviewed anything yet.</p>`;
}

(async function init() {
  accountUser = await requireLogin();
  if (!accountUser) return;
  loadProfile();
  loadOrders();
  loadMyReviews();
})();
