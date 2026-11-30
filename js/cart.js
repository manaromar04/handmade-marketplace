// Hirfa — cart.js
// The shopping cart is saved in localStorage, so it survives page reloads.
// Each item: { product_id, name, price, image_url, stock, quantity }
// (The price here is only for display. At checkout the database uses the real price.)

const CART_KEY = "hirfa_cart";

function getCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY)) || [];
  } catch {
    return []; // if the saved value is damaged, start with an empty cart
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartCount();
}

function addToCart(product, quantity = 1) {
  const cart = getCart();
  const existing = cart.find(item => item.product_id === product.product_id);
  const already = existing ? existing.quantity : 0;
  if (already + quantity > product.stock) {
    showToast(`Sorry, only ${product.stock} in stock`);
    return;
  }
  if (existing) {
    existing.quantity += quantity;
  } else {
    cart.push({ ...product, quantity });
  }
  saveCart(cart);
  showToast(`Added ${product.name} to your cart`);
}

// Used by the "Add" buttons on product cards
function addToCartById(productId) {
  const product = productCache[productId];
  if (product) addToCart(product, 1);
}

function updateQuantity(productId, quantity) {
  quantity = parseInt(quantity, 10); // input values are text, so convert to a number
  const cart = getCart();
  const item = cart.find(i => i.product_id === productId);
  if (!item) return;
  if (!quantity || quantity <= 0) return removeFromCart(productId);
  item.quantity = Math.min(quantity, item.stock, 20); // never more than the stock or 20
  saveCart(cart);
}

function removeFromCart(productId) {
  saveCart(getCart().filter(item => item.product_id !== productId));
}

function clearCart() {
  localStorage.removeItem(CART_KEY);
  updateCartCount();
}

function cartTotal() {
  return getCart().reduce((sum, item) => sum + item.price * item.quantity, 0);
}

// Number shown next to "Cart" in the menu
function updateCartCount() {
  const badge = document.getElementById("cart-count");
  if (!badge) return;
  badge.textContent = getCart().reduce((sum, item) => sum + item.quantity, 0);
}

updateCartCount();
