// Hirfa — search.js
// Smart Search (Part F).
// Step 1: understand a plain-language request, e.g. "silver jewelry under 200 in stock",
//         and turn it into filters (keywords, category, price range, stock, rating).
// Step 2: send the filters to the database function search_products()
//         with supabaseClient.rpc(...)  →  POST /rest/v1/rpc/search_products
//         The database finds products that match EVERY keyword and ranks them by relevance.

let categories = []; // [{category_id, category_name}]

// Words that point to a category (including common spellings and singular forms)
const CATEGORY_WORDS = {
  Jewelry: ["jewelry", "jewellery", "jewel", "jewels"],
  Decorations: ["decoration", "decorations", "decor", "home"],
  Candles: ["candle", "candles"],
  Accessories: ["accessory", "accessories"],
  Gifts: ["gift", "gifts", "present", "presents"],
};

// Filler words that should not be searched for
const STOP_WORDS = new Set(["a", "an", "the", "for", "with", "and", "or", "of", "in", "on", "to", "me",
  "my", "show", "find", "want", "need", "some", "something", "i", "is", "that", "are", "items", "item",
  "products", "product", "handmade", "aed", "dhs", "dirham", "dirhams", "please", "looking", "nice"]);

// Turn a sentence into a filters object
function parseQuery(text) {
  let q = " " + text.toLowerCase().replace(/[^\w\s.-]/g, " ") + " ";
  const filters = { keywords: "", cat_id: null, min_price: null, max_price: null, in_stock: false, min_rating: null };
  let m;

  // "between 50 and 100", "50 to 100", "50-100"
  if ((m = q.match(/between\s+(\d+(?:\.\d+)?)\s+(?:and|to)\s+(\d+(?:\.\d+)?)/)) ||
      (m = q.match(/\s(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s/))) {
    filters.min_price = Math.min(+m[1], +m[2]);
    filters.max_price = Math.max(+m[1], +m[2]);
    q = q.replace(m[0], " ");
  }
  // "under 200", "below 200", "less than 200", "max 200", "cheaper than 200"
  if ((m = q.match(/(?:under|below|less than|cheaper than|max|maximum|up to)\s+(\d+(?:\.\d+)?)/))) {
    filters.max_price = +m[1];
    q = q.replace(m[0], " ");
  }
  // "over 100", "above 100", "more than 100", "min 100"
  if ((m = q.match(/(?:over|above|more than|min|minimum|at least)\s+(\d+(?:\.\d+)?)/))) {
    filters.min_price = +m[1];
    q = q.replace(m[0], " ");
  }
  // "4 stars", "4 star", "rated 4", "4+ stars"
  if ((m = q.match(/(\d(?:\.\d)?)\s*\+?\s*stars?/)) || (m = q.match(/rated\s+(\d(?:\.\d)?)/))) {
    filters.min_rating = Math.min(5, +m[1]);
    q = q.replace(m[0], " ");
  }
  // "in stock", "available"
  if (/\bin stock\b|\bavailable\b|\bin-stock\b/.test(q)) {
    filters.in_stock = true;
    q = q.replace(/\bin stock\b|\bavailable\b|\bin-stock\b/g, " ");
  }

  // Category words
  const words = q.split(/\s+/).filter(Boolean);
  const keywords = [];
  for (const word of words) {
    const catName = Object.keys(CATEGORY_WORDS).find(name => CATEGORY_WORDS[name].includes(word));
    const cat = catName && categories.find(c => c.category_name === catName);
    if (cat && !filters.cat_id) {
      filters.cat_id = cat.category_id;
    } else if (!STOP_WORDS.has(word) && isNaN(word) && word.length >= 2) {
      // simple singular form, so "candles" also finds "candle" ("glass" is left alone)
      keywords.push(word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
    }
  }
  filters.keywords = keywords.join(" ");
  return filters;
}

// Copy the filters into the form, so the user can see (and adjust) what was understood
function fillForm(f) {
  document.getElementById("f-keywords").value = f.keywords || "";
  document.getElementById("f-category").value = f.cat_id || "";
  document.getElementById("f-min").value = f.min_price ?? "";
  document.getElementById("f-max").value = f.max_price ?? "";
  document.getElementById("f-rating").value = f.min_rating ? String(f.min_rating) : "";
  document.getElementById("f-stock").checked = f.in_stock;
}

function readForm() {
  const num = id => {
    const v = document.getElementById(id).value;
    return v === "" ? null : Number(v);
  };
  return {
    keywords: document.getElementById("f-keywords").value.trim(),
    cat_id: num("f-category"),
    min_price: num("f-min"),
    max_price: num("f-max"),
    in_stock: document.getElementById("f-stock").checked,
    min_rating: num("f-rating"),
    sort_by: document.getElementById("f-sort").value,
  };
}

// Show the filters as small labels: "Keywords: silver · Category: Jewelry · Max AED 200"
function showUnderstood(f) {
  const parts = [];
  if (f.keywords) parts.push(`Keywords: ${esc(f.keywords)}`);
  if (f.cat_id) parts.push(`Category: ${esc((categories.find(c => c.category_id === f.cat_id) || {}).category_name)}`);
  if (f.min_price !== null) parts.push(`Min ${formatAED(f.min_price)}`);
  if (f.max_price !== null) parts.push(`Max ${formatAED(f.max_price)}`);
  if (f.in_stock) parts.push("In stock only");
  if (f.min_rating) parts.push(`${f.min_rating}★ and up`);
  document.getElementById("understood").innerHTML = parts.length
    ? `<span class="muted">Searching for:</span>` + parts.map(p => `<span class="pill">${p}</span>`).join("")
    : "";
}

async function runSearch() {
  const f = readForm();
  if (f.min_price !== null && f.max_price !== null && f.min_price > f.max_price) {
    showAlert(document.getElementById("results"), "The minimum price is higher than the maximum price.");
    return;
  }
  showUnderstood(f);
  const results = document.getElementById("results");
  results.innerHTML = `<div class="loading" style="grid-column:1/-1">Searching…</div>`;

  // Call the database function (Supabase REST: POST /rest/v1/rpc/search_products)
  const { data, error } = await supabaseClient.rpc("search_products", {
    keywords: f.keywords,
    cat_id: f.cat_id,
    min_price: f.min_price,
    max_price: f.max_price,
    in_stock: f.in_stock,
    min_rating: f.min_rating,
    sort_by: f.sort_by,
  });

  if (error) {
    showAlert(results, "Search failed: " + error.message);
    return;
  }
  document.getElementById("result-count").textContent =
    `${data.length} result${data.length === 1 ? "" : "s"}${f.sort_by === "relevance" && f.keywords ? ", best matches first" : ""}`;

  results.innerHTML = data.length
    ? data.map(p => {
        const card = productCardHtml(p, { avg_rating: p.avg_rating, review_count: p.review_count });
        // Show the relevance score when keywords were used
        return f.keywords ? card.replace(`<span class="cat">`, `<span class="relevance">match score ${p.relevance}</span><span class="cat">`) : card;
      }).join("")
    : `<div class="empty" style="grid-column:1/-1">No products match all of these conditions. Try removing a filter.</div>`;
}

// Plain-language box
document.getElementById("nl-form").addEventListener("submit", e => {
  e.preventDefault();
  const text = document.getElementById("nl-input").value.trim();
  fillForm(parseQuery(text));
  runSearch();
});

// Example buttons
document.querySelectorAll("#examples button").forEach(btn => {
  btn.addEventListener("click", () => {
    document.getElementById("nl-input").value = btn.textContent;
    fillForm(parseQuery(btn.textContent));
    runSearch();
  });
});

// Manual filters
document.getElementById("filter-form").addEventListener("submit", e => {
  e.preventDefault();
  runSearch();
});
document.getElementById("reset-btn").addEventListener("click", () => {
  document.getElementById("nl-input").value = "";
  document.getElementById("filter-form").reset();
  runSearch();
});

(async function init() {
  const { data, error } = await supabaseClient.from("category").select("category_id, category_name").order("category_id");
  if (!error) {
    categories = data;
    document.getElementById("f-category").innerHTML = `<option value="">All</option>` +
      data.map(c => `<option value="${c.category_id}">${esc(c.category_name)}</option>`).join("");
  }
  runSearch(); // show everything at first
})();
