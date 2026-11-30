// Hirfa — cart-page.js
// Cart page: show the items saved in localStorage, change quantities, remove items.

function renderCart() {
  const cart = getCart();
  const itemsDiv = document.getElementById("cart-items");
  const summary = document.getElementById("cart-summary");

  if (cart.length === 0) {
    itemsDiv.innerHTML = `<div class="empty"><h2>Your cart is empty</h2><p>Find something you love.</p><a class="btn" href="products.html">Browse products</a></div>`;
    summary.innerHTML = `<h2>Summary</h2><p class="muted">No items yet.</p>`;
    return;
  }

  itemsDiv.innerHTML = cart.map(item => `
    <div class="cart-item">
      <a href="product-detail.html?id=${item.product_id}"><img src="${esc(item.image_url || "images/logo.svg")}" alt="${esc(item.name)}"></a>
      <div>
        <div class="top">
          <a href="product-detail.html?id=${item.product_id}" style="color:inherit;text-decoration:none"><b>${esc(item.name)}</b></a>
          <span class="price">${formatAED(item.price * item.quantity)}</span>
        </div>
        <span class="muted" style="font-size:.88rem">${formatAED(item.price)} each</span>
        <div class="controls">
          <div class="qty">
            <button type="button" onclick="changeItem(${item.product_id}, -1)" aria-label="Less">−</button>
            <input type="number" min="1" max="${item.stock}" value="${item.quantity}"
                   onchange="updateQuantity(${item.product_id}, this.value); renderCart();" aria-label="Quantity">
            <button type="button" onclick="changeItem(${item.product_id}, 1)" aria-label="More">+</button>
          </div>
          <button class="link-btn" onclick="removeFromCart(${item.product_id}); renderCart();">Remove</button>
        </div>
      </div>
    </div>`).join("");

  const count = cart.reduce((s, i) => s + i.quantity, 0);
  summary.innerHTML = `
    <h2>Summary</h2>
    <div class="summary-line"><span>Items (${count})</span><span>${formatAED(cartTotal())}</span></div>
    <div class="summary-line"><span>Delivery in the UAE</span><span>Free</span></div>
    <div class="summary-line summary-total"><span>Total</span><span>${formatAED(cartTotal())}</span></div>
    <a class="btn btn-block" href="checkout.html" style="margin-top:1rem">Proceed to checkout</a>
    <button class="link-btn" style="margin-top:1rem" onclick="if (confirm('Empty your cart?')) { clearCart(); renderCart(); }">Empty cart</button>`;
}

function changeItem(productId, step) {
  const item = getCart().find(i => i.product_id === productId);
  if (!item) return;
  if (step > 0 && item.quantity >= item.stock) {
    showToast(`Only ${item.stock} in stock`);
    return;
  }
  updateQuantity(productId, item.quantity + step);
  renderCart();
}

renderCart();
