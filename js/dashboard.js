// Hirfa — dashboard.js
// Analytics dashboard (Part G). The figures are calculated in the database by SQL
// functions (dashboard_summary, sales_by_day, sales_by_category, top_products),
// called with supabaseClient.rpc(...). Those functions refuse anyone who is not an admin.
// Charts are drawn with Chart.js.

const COLORS = ["#c2643c", "#2f4a3a", "#c9a24b", "#9db09a", "#3e5c8a", "#d98c5f"];

async function loadDashboard() {
  const admin = await requireAdmin();
  if (!admin) return;

  // Run the requests at the same time
  const [summary, days, categories, top, lowStock, ratings, products] = await Promise.all([
    supabaseClient.rpc("dashboard_summary"),
    supabaseClient.rpc("sales_by_day", { days: 14 }),
    supabaseClient.rpc("sales_by_category"),
    supabaseClient.rpc("top_products", { limit_count: 5 }),
    // Low stock: a normal SELECT with a filter (stock <= 5), lowest first
    supabaseClient.from("product").select("product_id, name, stock").lte("stock", 5).order("stock"),
    supabaseClient.from("product_rating_summary").select("*").order("avg_rating", { ascending: false }).order("review_count", { ascending: false }).limit(5),
    supabaseClient.from("product").select("product_id, name"),
  ]);

  const firstError = [summary, days, categories, top, lowStock, ratings, products].find(r => r.error);
  if (firstError) {
    showAlert(document.getElementById("kpis"), "Could not load analytics: " + firstError.error.message);
    return;
  }

  // ---- KPI cards ----
  const s = summary.data;
  document.getElementById("kpis").innerHTML = `
    <div class="kpi"><span>Total sales</span><b>${formatAED(s.total_sales)}</b></div>
    <div class="kpi"><span>Orders</span><b>${s.total_orders}</b></div>
    <div class="kpi"><span>Average order</span><b>${formatAED(s.avg_order_value)}</b></div>
    <div class="kpi"><span>Products</span><b>${s.total_products}</b></div>
    <div class="kpi"><span>Customers</span><b>${s.total_customers}</b></div>
    <div class="kpi"><span>Reviews</span><b>${s.total_reviews}</b></div>
    <div class="kpi"><span>Average rating</span><b>${Number(s.avg_rating).toFixed(2)} ★</b></div>
    <div class="kpi warn"><span>Low-stock products</span><b>${s.low_stock}</b></div>`;

  Chart.defaults.font.family = "Inter, system-ui, sans-serif";
  Chart.defaults.color = "#7b6d64";
  // Accessibility: no chart animation for people who turned on "reduce motion"
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) Chart.defaults.animation = false;

  // ---- Sales per day (line) ----
  new Chart(document.getElementById("chart-days"), {
    type: "line",
    data: {
      labels: days.data.map(d => new Date(d.day).toLocaleDateString("en-GB", { day: "numeric", month: "short" })),
      datasets: [{
        label: "Revenue (AED)", data: days.data.map(d => Number(d.revenue)),
        borderColor: COLORS[0], backgroundColor: "rgba(194,100,60,.12)", fill: true, tension: .15, pointRadius: 4,
      }],
    },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
  });

  // ---- Revenue by category (doughnut) ----
  new Chart(document.getElementById("chart-categories"), {
    type: "doughnut",
    data: {
      labels: categories.data.map(c => c.category_name),
      datasets: [{ data: categories.data.map(c => Number(c.revenue)), backgroundColor: COLORS, borderWidth: 2 }],
    },
    options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } },
  });

  // ---- Most popular products (horizontal bar) ----
  new Chart(document.getElementById("chart-top"), {
    type: "bar",
    data: {
      labels: top.data.map(p => p.name),
      datasets: [{ label: "Units sold", data: top.data.map(p => Number(p.units_sold)), backgroundColor: COLORS[1], borderRadius: 6 }],
    },
    options: { indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } },
  });

  // ---- Tables ----
  document.getElementById("low-stock").innerHTML = lowStock.data.length
    ? lowStock.data.map(p => `<tr><td><a href="product-detail.html?id=${p.product_id}">${esc(p.name)}</a></td>
        <td><span class="status ${p.stock === 0 ? "status-Cancelled" : "status-Pending"}">${p.stock === 0 ? "Sold out" : p.stock}</span></td></tr>`).join("")
    : `<tr><td colspan="2">All products are well stocked.</td></tr>`;

  const names = Object.fromEntries(products.data.map(p => [p.product_id, p.name]));
  document.getElementById("best-rated").innerHTML = ratings.data.map(r => `
    <tr><td><a href="product-detail.html?id=${r.product_id}">${esc(names[r.product_id])}</a></td>
        <td>${starsHtml(r.avg_rating)} ${Number(r.avg_rating).toFixed(1)}</td><td>${r.review_count}</td></tr>`).join("");
}

loadDashboard();
