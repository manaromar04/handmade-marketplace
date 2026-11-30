// Hirfa — checkout.js
// Checkout (logged-in customers only):
//   1. validate the delivery form
//   2. INSERT one row into orders
//   3. INSERT one row per cart item into order_items
//   4. clear the cart and open the confirmation page
// The database (triggers) sets the real prices, checks stock and calculates the total,
// so changing prices in the browser has no effect.

let checkoutUser = null;

async function initCheckout() {
  checkoutUser = await requireLogin(); // visitors are sent to login.html
  if (!checkoutUser) return;

  const profile = await getProfile();
  document.getElementById("checkout-user").textContent = `Logged in as ${checkoutUser.email}`;
  if (profile) {
    document.getElementById("name").value = profile.full_name || "";
    document.getElementById("phone").value = profile.phone || "";
  }
  renderSummary();
}

function renderSummary() {
  const cart = getCart();
  const summary = document.getElementById("checkout-summary");
  if (cart.length === 0) {
    summary.innerHTML = `<h2>Order summary</h2><p>Your cart is empty. <a href="products.html">Browse products</a></p>`;
    document.getElementById("place-order").disabled = true;
    return;
  }
  summary.innerHTML = `<h2>Order summary</h2>` +
    cart.map(i => `
      <div class="mini-item">
        <img src="${esc(i.image_url || "images/logo.svg")}" alt="">
        <span>${i.quantity} × ${esc(i.name)}</span>
        <span>${formatAED(i.price * i.quantity)}</span>
      </div>`).join("") +
    `<div class="summary-line"><span>Delivery</span><span>Free</span></div>
     <div class="summary-line summary-total"><span>Total</span><span>${formatAED(cartTotal())}</span></div>`;
}

// ---------- Form validation ----------
function validate() {
  const fields = {
    name: document.getElementById("name").value.trim(),
    phone: document.getElementById("phone").value.trim(),
    address: document.getElementById("address").value.trim(),
    city: document.getElementById("city").value,
  };
  const errors = {};
  if (fields.name.length < 3) errors.name = "Please enter your full name.";
  // UAE-style numbers: optional +, 7–15 digits; spaces and dashes are ignored
  if (!/^\+?[0-9]{7,15}$/.test(fields.phone.replace(/[\s-]/g, ""))) errors.phone = "Enter a valid phone number, e.g. +971 50 123 4567.";
  if (fields.address.length < 6) errors.address = "Please enter your full address.";
  if (!fields.city) errors.city = "Please choose your emirate.";

  ["name", "phone", "address", "city"].forEach(k => {
    document.getElementById("err-" + k).textContent = errors[k] || "";
  });
  return Object.keys(errors).length ? null : fields;
}

document.getElementById("checkout-form").addEventListener("submit", async e => {
  e.preventDefault();
  const fields = validate();
  if (fields) await placeOrder(fields);
});

// ---------- Save the order ----------
async function placeOrder(fields) {
  const message = document.getElementById("checkout-message");
  const cart = getCart();
  if (cart.length === 0) { showAlert(message, "Your cart is empty."); return; }

  const button = document.getElementById("place-order");
  button.disabled = true;
  button.textContent = "Placing order…";

  // 1. INSERT the order. select().single() returns the new row, including its order_id.
  //    (RLS only allows customer_id = your own id, status 'Pending' and total 0.)
  const { data: order, error } = await supabaseClient
    .from("orders")
    .insert({
      customer_id: checkoutUser.id,
      shipping_name: fields.name,
      shipping_address: fields.address,
      shipping_city: fields.city,
      phone: fields.phone.replace(/[\s-]/g, ""),
    })
    .select()
    .single();

  if (error) {
    showAlert(message, "Could not place your order: " + error.message);
    button.disabled = false;
    button.textContent = "Place order";
    return;
  }

  // 2. INSERT all the order items in ONE request (if one item fails, none are saved)
  const items = cart.map(item => ({
    order_id: order.order_id,
    product_id: item.product_id,
    quantity: item.quantity,
  }));
  const { error: itemsError } = await supabaseClient.from("order_items").insert(items);

  if (itemsError) {
    // 3a. Something failed (for example, not enough stock): DELETE the empty order again
    await supabaseClient.from("orders").delete().eq("order_id", order.order_id);
    showAlert(message, "Your order was not placed: " + itemsError.message + ". Please update your cart.");
    button.disabled = false;
    button.textContent = "Place order";
    return;
  }

  // 3b. Success: clear the cart only after both inserts worked
  clearCart();
  window.location.href = `order-confirmation.html?id=${order.order_id}`;
}

initCheckout();
