// Hirfa — order-confirmation.js
// Shows the order that was just placed: order-confirmation.html?id=12
// RLS makes sure you can only open your own orders.

async function loadConfirmation() {
  const user = await requireLogin();
  if (!user) return;
  const box = document.getElementById("confirmation");
  const orderId = Number(getParam("id"));

  // SELECT the order with its items and each item's product (two JOINs)
  const { data: order, error } = await supabaseClient
    .from("orders")
    .select("order_id, order_date, status, total, shipping_name, shipping_address, shipping_city, phone, order_items(quantity, unit_price, product(product_id, name, image_url))")
    .eq("order_id", orderId)
    .maybeSingle();

  if (error) { showAlert(box, error.message); return; }
  if (!order) {
    box.innerHTML = `<div class="empty"><h2>Order not found</h2><p>This order does not exist or belongs to another account.</p><a class="btn" href="account.html">My orders</a></div>`;
    return;
  }

  box.innerHTML = `
    <div class="confirm-hero">
      <div class="tick">✓</div>
      <h1>Thank you, ${esc(order.shipping_name.split(" ")[0])}!</h1>
      <p class="muted">Your order <b>#${order.order_id}</b> has been placed and saved.</p>
    </div>
    <div class="two-col">
      <div class="card">
        <h2>Items</h2>
        ${order.order_items.map(i => `
          <div class="mini-item">
            <img src="${esc(i.product.image_url)}" alt="">
            <span>${i.quantity} × <a href="product-detail.html?id=${i.product.product_id}">${esc(i.product.name)}</a></span>
            <span>${formatAED(i.quantity * i.unit_price)}</span>
          </div>`).join("")}
        <div class="summary-line summary-total"><span>Total</span><span>${formatAED(order.total)}</span></div>
      </div>
      <div class="card">
        <h2>Details</h2>
        <dl class="meta">
          <dt>Order</dt><dd>#${order.order_id}</dd>
          <dt>Date</dt><dd>${new Date(order.order_date).toLocaleString("en-GB")}</dd>
          <dt>Status</dt><dd><span class="status status-${esc(order.status)}">${esc(order.status)}</span></dd>
          <dt>Deliver to</dt><dd>${esc(order.shipping_name)}<br>${esc(order.shipping_address)}, ${esc(order.shipping_city)}</dd>
          <dt>Phone</dt><dd>${esc(order.phone)}</dd>
          <dt>Payment</dt><dd>Cash on delivery</dd>
        </dl>
        <div class="buy-row">
          <a class="btn" href="products.html">Continue shopping</a>
          <a class="btn btn-outline" href="account.html">My orders</a>
        </div>
      </div>
    </div>`;
}

loadConfirmation();
