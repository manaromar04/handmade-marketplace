// Hirfa — product-detail.js
// Product details page (product-detail.html?id=3) and the reviews feature:
//   SELECT reviews · INSERT a review · UPDATE your review · DELETE your review

const productId = Number(getParam("id"));
let currentProduct = null;
let currentUser = null;

async function loadProduct() {
  const area = document.getElementById("product-area");
  if (!productId) {
    area.innerHTML = `<div class="empty">No product selected. <a href="products.html">Back to the shop</a></div>`;
    document.getElementById("reviews-section").classList.add("hidden");
    return;
  }

  // SELECT one product and its category (JOIN through category_id)
  const { data: p, error } = await supabaseClient
    .from("product")
    .select("*, category(category_id, category_name)")
    .eq("product_id", productId)
    .maybeSingle();

  if (error) { showAlert(area, "Could not load product: " + error.message); return; }
  if (!p) {
    area.innerHTML = `<div class="empty"><h2>Product not found</h2><a href="products.html">Back to the shop</a></div>`;
    document.getElementById("reviews-section").classList.add("hidden");
    return;
  }
  currentProduct = p;
  document.title = `${p.name} · Hirfa`;

  const stockText = p.stock <= 0 ? `<span class="stock-out">Sold out</span>`
    : p.stock <= 5 ? `<span class="stock-low">Only ${p.stock} left</span>`
    : `<span class="stock-ok">In stock (${p.stock} available)</span>`;

  area.innerHTML = `
    <p class="breadcrumb"><a href="products.html">Shop</a> /
      <a href="products.html?category=${p.category.category_id}">${esc(p.category.category_name)}</a> / ${esc(p.name)}</p>
    <div class="detail">
      <div class="detail-img"><img src="${esc(p.image_url || "images/logo.svg")}" alt="${esc(p.name)}"></div>
      <div>
        <a class="cat-link" href="products.html?category=${p.category.category_id}">${esc(p.category.category_name)}</a>
        <h1>${esc(p.name)}</h1>
        <div id="detail-rating"></div>
        <p class="price">${formatAED(p.price)}</p>
        <p>${esc(p.description)}</p>
        <dl class="meta">
          <dt>Made by</dt><dd>${esc(p.artisan)}</dd>
          <dt>Materials</dt><dd>${esc(p.materials || "—")}</dd>
          <dt>Availability</dt><dd>${stockText}</dd>
        </dl>
        <div class="buy-row">
          <div class="qty">
            <button type="button" onclick="changeQty(-1)" aria-label="Less">−</button>
            <input id="qty" type="number" value="1" min="1" max="${Math.max(1, Math.min(p.stock, 20))}" aria-label="Quantity">
            <button type="button" onclick="changeQty(1)" aria-label="More">+</button>
          </div>
          <button class="btn" id="add-btn" ${p.stock <= 0 ? "disabled" : ""}>${p.stock <= 0 ? "Sold out" : "Add to cart"}</button>
          <a class="btn btn-outline" href="cart.html">View cart</a>
        </div>
      </div>
    </div>`;

  document.getElementById("add-btn").addEventListener("click", () => {
    const qty = parseInt(document.getElementById("qty").value, 10) || 1;
    addToCart({ product_id: p.product_id, name: p.name, price: Number(p.price), image_url: p.image_url, stock: p.stock }, qty);
  });
}

function changeQty(step) {
  const input = document.getElementById("qty");
  const max = Number(input.max);
  input.value = Math.min(max, Math.max(1, (parseInt(input.value, 10) || 1) + step));
}

// ---------------- Reviews ----------------

async function loadReviews() {
  // SELECT all reviews for this product, newest first (reviews are public)
  const { data: reviews, error } = await supabaseClient
    .from("reviews")
    .select("review_id, customer_id, reviewer_name, rating, comment, created_at, updated_at")
    .eq("product_id", productId)
    .order("created_at", { ascending: false });

  if (error) { showAlert(document.getElementById("review-list"), error.message); return; }

  const count = reviews.length;
  const avg = count ? reviews.reduce((s, r) => s + r.rating, 0) / count : 0;
  document.getElementById("review-summary").innerHTML = count
    ? `<span class="big">${avg.toFixed(1)}</span><div>${starsHtml(avg)}<br><span class="muted">${count} review${count > 1 ? "s" : ""}</span></div>`
    : `<p class="muted">No reviews yet. Be the first to review this product.</p>`;
  const ratingSlot = document.getElementById("detail-rating");
  if (ratingSlot) ratingSlot.innerHTML = count ? starsHtml(avg, count) : "";

  document.getElementById("review-list").innerHTML = reviews.map(r => {
    const mine = currentUser && r.customer_id === currentUser.id;
    const edited = r.updated_at && new Date(r.updated_at) - new Date(r.created_at) > 60000 ? " · edited" : "";
    return `
      <div class="review">
        <header>
          <div><b>${esc(r.reviewer_name)}</b>${mine ? `<span class="mine">Your review</span>` : ""}<br>${starsHtml(r.rating)}</div>
          <span class="muted" style="font-size:.85rem">${new Date(r.created_at).toLocaleDateString("en-GB")}${edited}</span>
        </header>
        ${r.comment ? `<p>${esc(r.comment)}</p>` : ""}
      </div>`;
  }).join("");

  renderReviewForm(reviews.find(r => currentUser && r.customer_id === currentUser.id));
}

// Show "write a review" (INSERT) or "edit your review" (UPDATE/DELETE)
function renderReviewForm(myReview) {
  const area = document.getElementById("review-form-area");
  if (!currentUser) {
    area.innerHTML = `<p class="alert alert-info"><a href="login.html?next=${encodeURIComponent("product-detail.html?id=" + productId)}">Log in</a> to write a review.</p>`;
    return;
  }
  const stars = [5, 4, 3, 2, 1].map(n => `
    <input type="radio" name="rating" id="star${n}" value="${n}" ${myReview && myReview.rating === n ? "checked" : ""}>
    <label for="star${n}" title="${n} star${n > 1 ? "s" : ""}">★</label>`).join("");

  area.innerHTML = `
    <form class="card" id="review-form" style="margin-bottom:1rem">
      <h3>${myReview ? "Edit your review" : "Write a review"}</h3>
      <div id="review-message"></div>
      <div class="form-row"><label>Your rating</label><div class="star-input">${stars}</div></div>
      <div class="form-row"><label for="review-comment">Comment (optional)</label>
        <textarea id="review-comment" rows="3" maxlength="1000" placeholder="What did you like? How was the quality?">${myReview ? esc(myReview.comment || "") : ""}</textarea></div>
      <div class="buy-row">
        <button class="btn" type="submit">${myReview ? "Update review" : "Post review"}</button>
        ${myReview ? `<button class="btn btn-danger" type="button" id="delete-review">Delete review</button>` : ""}
      </div>
    </form>`;

  document.getElementById("review-form").addEventListener("submit", e => {
    e.preventDefault();
    saveReview(myReview);
  });
  if (myReview) {
    document.getElementById("delete-review").addEventListener("click", () => deleteReview(myReview.review_id));
  }
}

async function saveReview(myReview) {
  const message = document.getElementById("review-message");
  const checked = document.querySelector('input[name="rating"]:checked');
  const comment = document.getElementById("review-comment").value.trim();
  if (!checked) { showAlert(message, "Please choose a rating from 1 to 5 stars."); return; }
  const rating = Number(checked.value);

  let error;
  if (myReview) {
    // UPDATE your own review (RLS: customer_id must equal auth.uid())
    ({ error } = await supabaseClient
      .from("reviews")
      .update({ rating, comment: comment || null })
      .eq("review_id", myReview.review_id));
  } else {
    // INSERT a new review (the UNIQUE constraint stops a second review of the same product)
    ({ error } = await supabaseClient
      .from("reviews")
      .insert({ product_id: productId, customer_id: currentUser.id, rating, comment: comment || null }));
  }

  if (error) {
    const text = error.code === "23505" ? "You have already reviewed this product." : error.message;
    showAlert(message, text);
    return;
  }
  showToast(myReview ? "Review updated" : "Thank you for your review!");
  loadReviews();
}

async function deleteReview(reviewId) {
  if (!confirm("Delete your review?")) return;
  // DELETE your own review (RLS blocks deleting anyone else's)
  const { error } = await supabaseClient.from("reviews").delete().eq("review_id", reviewId);
  if (error) { showAlert(document.getElementById("review-message"), error.message); return; }
  showToast("Review deleted");
  loadReviews();
}

(async function init() {
  currentUser = await getCurrentUser();
  await loadProduct();
  if (currentProduct) loadReviews();
})();
