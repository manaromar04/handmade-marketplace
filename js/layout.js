// Hirfa — layout.js
// Draws the same header (navigation) and footer on every page, so the menu is
// written once. Each page says which link is active with <body data-page="...">.

function renderLayout() {
  const page = document.body.dataset.page || "";
  const link = (href, label, key) =>
    `<a href="${href}" class="${page === key ? "active" : ""}">${label}</a>`;

  const header = document.createElement("header");
  header.className = "site-header";
  header.innerHTML = `
    <div class="container header-inner">
      <a class="brand" href="index.html">
        <img src="images/logo.svg" alt="Hirfa logo">
        <span>Hirfa<small>Handmade marketplace</small></span>
      </a>
      <button class="nav-toggle" aria-label="Open menu" onclick="document.getElementById('main-nav').classList.toggle('open')">☰</button>
      <nav class="main-nav" id="main-nav">
        ${link("index.html", "Home", "home")}
        ${link("products.html", "Shop", "shop")}
        ${link("search.html", "Smart Search", "search")}
        ${link("about.html", "About", "about")}
        <a href="cart.html" class="cart-link ${page === "cart" ? "active" : ""}">Cart <span class="badge" id="cart-count">0</span></a>
        <span id="auth-nav-slot" style="display:contents"><a href="login.html">Login</a></span>
      </nav>
    </div>`;
  document.body.prepend(header);

  const footer = document.createElement("footer");
  footer.className = "site-footer";
  footer.innerHTML = `
    <div class="container footer-inner">
      <div>
        <b>Hirfa · حِرفة</b>
        <p>A marketplace for handmade pieces from independent UAE makers.</p>
      </div>
      <div>
        <p><a href="products.html">Shop</a><br><a href="search.html">Smart Search</a><br><a href="about.html">About</a></p>
      </div>
      <div>
        <p>INT424 Final Project<br>Manar Omar · 202311439<br>Ajman University</p>
      </div>
    </div>`;
  document.body.appendChild(footer);
}

renderLayout();
