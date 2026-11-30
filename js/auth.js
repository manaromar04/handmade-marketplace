// Hirfa — auth.js
// Supabase Auth helpers: show the login state in the menu, log out,
// and protect pages that need a logged-in customer or an admin.

// The logged-in user (or null). getUser() asks Supabase to verify the session.
async function getCurrentUser() {
  const { data: { user } } = await supabaseClient.auth.getUser();
  return user;
}

// The logged-in user's row in the customers table (SELECT, allowed by RLS for your own row only)
async function getProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { data, error } = await supabaseClient
    .from("customers")
    .select("customer_id, full_name, email, phone, is_admin")
    .eq("customer_id", user.id)
    .single();
  if (error) { console.error(error); return null; }
  return data;
}

// Update the menu: "Login" for visitors, or account links for logged-in users
async function updateNavForAuth() {
  const slot = document.getElementById("auth-nav-slot");
  if (!slot) return;
  const profile = await getProfile();
  const page = document.body.dataset.page || "";
  if (!profile) {
    slot.innerHTML = `<a href="login.html" class="${page === "login" ? "active" : ""}">Login</a>
                      <a href="register.html" class="${page === "register" ? "active" : ""}">Register</a>`;
    return;
  }
  const adminLinks = profile.is_admin
    ? `<a href="admin.html" class="${page === "admin" ? "active" : ""}">Admin</a>
       <a href="dashboard.html" class="${page === "dashboard" ? "active" : ""}">Dashboard</a>`
    : "";
  slot.innerHTML = `
    ${adminLinks}
    <a href="account.html" class="${page === "account" ? "active" : ""}">My Account</a>
    <span class="nav-user"></span>
    <a href="#" id="logout-link">Log out</a>`;
  // textContent (not innerHTML) so the name can never be run as HTML
  slot.querySelector(".nav-user").textContent = "Hi, " + profile.full_name.split(" ")[0];
  document.getElementById("logout-link").addEventListener("click", e => { e.preventDefault(); logout(); });
}

async function logout() {
  await supabaseClient.auth.signOut();
  window.location.href = "index.html";
}

// Send visitors who are not logged in to the login page, then back here afterwards
async function requireLogin() {
  const user = await getCurrentUser();
  if (!user) {
    const back = encodeURIComponent(window.location.pathname.split("/").pop() + window.location.search);
    window.location.href = `login.html?next=${back}`;
    return null;
  }
  return user;
}

// Admin pages: must be logged in AND have is_admin = true.
// (This only hides the page. The real protection is RLS + the is_admin() checks in the database.)
async function requireAdmin() {
  const user = await requireLogin();
  if (!user) return null;
  const profile = await getProfile();
  if (!profile || !profile.is_admin) {
    document.querySelector("main").innerHTML = `
      <div class="container narrow card center">
        <h2>Admins only</h2>
        <p class="muted">Your account does not have permission to view this page.</p>
        <a class="btn" href="index.html">Back to the shop</a>
      </div>`;
    return null;
  }
  return profile;
}

updateNavForAuth();
