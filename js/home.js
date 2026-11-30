// Hirfa — home.js
// Home page: categories, top-rated and newest products, and live store figures.

async function loadHome() {
  // SELECT all categories (table: category)
  const { data: categories, error: catError } = await supabaseClient
    .from("category")
    .select("category_id, category_name, description, image_url")
    .order("category_id");

  const catGrid = document.getElementById("category-grid");
  if (catError) {
    showAlert(catGrid, "Could not load categories: " + catError.message);
  } else {
    catGrid.innerHTML = categories.map(c => `
      <a class="cat-card" href="products.html?category=${c.category_id}">
        <img src="${esc(c.image_url)}" alt="${esc(c.category_name)}" loading="lazy">
        <div><b>${esc(c.category_name)}</b><small>${esc(c.description)}</small></div>
      </a>`).join("");
  }

  // SELECT all products with their category name (a JOIN through the foreign key)
  const { data: products, error } = await supabaseClient
    .from("product")
    .select("product_id, name, price, stock, artisan, image_url, created_at, category(category_name)");

  if (error) {
    showAlert(document.getElementById("featured-grid"), "Could not load products: " + error.message);
    return;
  }
  const ratings = await loadRatings();

  // Top rated: highest average rating first, then most reviews
  const topRated = [...products]
    .filter(p => ratings[p.product_id])
    .sort((a, b) => ratings[b.product_id].avg_rating - ratings[a.product_id].avg_rating
                 || ratings[b.product_id].review_count - ratings[a.product_id].review_count)
    .slice(0, 4);
  document.getElementById("featured-grid").innerHTML =
    topRated.map(p => productCardHtml(p, ratings[p.product_id])).join("");

  // Newest: most recently added first
  const newest = [...products]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || b.product_id - a.product_id)
    .slice(0, 4);
  document.getElementById("new-grid").innerHTML =
    newest.map(p => productCardHtml(p, ratings[p.product_id])).join("");

  // Hero figures
  const makers = new Set(products.map(p => p.artisan)).size;
  const allRatings = Object.values(ratings);
  const reviewCount = allRatings.reduce((s, r) => s + r.review_count, 0);
  const avg = reviewCount
    ? allRatings.reduce((s, r) => s + r.avg_rating * r.review_count, 0) / reviewCount
    : 0;
  document.getElementById("stat-products").textContent = products.length;
  document.getElementById("stat-makers").textContent = makers;
  document.getElementById("stat-rating").textContent = avg ? avg.toFixed(1) + " ★" : "–";
}

loadHome();
