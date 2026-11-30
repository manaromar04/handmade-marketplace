// Hirfa — products.js
// Shop page. Search, category filter and sorting are all done BY THE DATABASE:
// each change builds a new Supabase query (a REST GET request with filters).

let selectedCategory = getParam("category") || ""; // from home page links, e.g. ?category=3
let ratings = {};
let searchTimer;

// Category buttons, loaded from the category table
async function loadCategoryChips() {
  const { data, error } = await supabaseClient
    .from("category")
    .select("category_id, category_name")
    .order("category_id");
  if (error) { console.error(error); return; }

  const chips = document.getElementById("category-chips");
  chips.innerHTML = `<button class="chip" data-id="">All</button>` +
    data.map(c => `<button class="chip" data-id="${c.category_id}">${esc(c.category_name)}</button>`).join("");

  chips.querySelectorAll(".chip").forEach(chip => {
    chip.classList.toggle("active", chip.dataset.id === selectedCategory);
    chip.addEventListener("click", () => {
      selectedCategory = chip.dataset.id;
      chips.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === chip));
      loadProducts();
    });
  });
}

async function loadProducts() {
  const grid = document.getElementById("product-grid");
  const term = document.getElementById("search-box").value.trim();
  const sort = document.getElementById("sort-select").value;

  // Build the query step by step: SELECT ... FROM product JOIN category
  let query = supabaseClient
    .from("product")
    .select("product_id, name, price, stock, artisan, image_url, category_id, category(category_name)");

  // Search by name: ILIKE = case-insensitive "contains"
  // (characters with a special meaning in filters are removed first)
  const safeTerm = term.replace(/[%_,()*\\]/g, "");
  if (safeTerm) query = query.ilike("name", `%${safeTerm}%`);

  // Filter by category
  if (selectedCategory) query = query.eq("category_id", Number(selectedCategory));

  // Sort
  if (sort === "price_asc")  query = query.order("price", { ascending: true });
  if (sort === "price_desc") query = query.order("price", { ascending: false });
  if (sort === "name")       query = query.order("name", { ascending: true });
  if (sort === "newest")     query = query.order("created_at", { ascending: false }).order("product_id", { ascending: false });

  const { data, error } = await query;

  if (error) {
    showAlert(grid, "Could not load products: " + error.message);
    return;
  }
  document.getElementById("result-count").textContent =
    `${data.length} product${data.length === 1 ? "" : "s"}${safeTerm ? ` matching "${safeTerm}"` : ""}`;

  grid.innerHTML = data.length
    ? data.map(p => productCardHtml(p, ratings[p.product_id])).join("")
    : `<div class="empty" style="grid-column:1/-1">No products found. Try another word or category.</div>`;
}

// Search as the user types (waits 300 ms after the last key, so we don't send a request per letter)
document.getElementById("search-box").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadProducts, 300);
});
document.getElementById("sort-select").addEventListener("change", loadProducts);

(async function init() {
  ratings = await loadRatings();
  await loadCategoryChips();
  await loadProducts();
})();
