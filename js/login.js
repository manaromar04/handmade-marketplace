// Hirfa — login.js
// Log in with Supabase Auth (email + password).

document.getElementById("login-form").addEventListener("submit", async e => {
  e.preventDefault();
  const message = document.getElementById("login-message");
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  if (!email || !password) { showAlert(message, "Please enter your email and password."); return; }

  const button = document.getElementById("login-btn");
  button.disabled = true;
  button.textContent = "Logging in…";

  const { error } = await supabaseClient.auth.signInWithPassword({ email, password });

  if (error) {
    // The same message for a wrong email or a wrong password, so attackers can't tell which emails exist
    showAlert(message, "Incorrect email or password.");
    button.disabled = false;
    button.textContent = "Log in";
    return;
  }

  // Go back to the page that sent us here (only pages on this site), otherwise the shop
  const next = getParam("next");
  window.location.href = next && /^[\w-]+\.html(\?[\w=&%.-]*)?$/.test(next) ? next : "products.html";
});

// Already logged in? Skip the form.
getCurrentUser().then(user => { if (user) window.location.href = "account.html"; });
