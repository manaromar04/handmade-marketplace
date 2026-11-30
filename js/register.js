// Hirfa — register.js
// Create an account with Supabase Auth. The name and phone are sent as user metadata;
// a database trigger (handle_new_user) then creates the matching row in customers.

document.getElementById("register-form").addEventListener("submit", async e => {
  e.preventDefault();
  const message = document.getElementById("register-message");
  const fullName = document.getElementById("full-name").value.trim();
  const email = document.getElementById("email").value.trim();
  const phone = document.getElementById("phone").value.replace(/[\s-]/g, "");
  const password = document.getElementById("password").value;
  const confirmPw = document.getElementById("confirm").value;

  // Validate before sending anything
  if (fullName.length < 3) return showAlert(message, "Please enter your full name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showAlert(message, "Please enter a valid email address.");
  if (phone && !/^\+?[0-9]{7,15}$/.test(phone)) return showAlert(message, "Please enter a valid phone number, or leave it empty.");
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password))
    return showAlert(message, "Your password needs at least 8 characters, including a letter and a number.");
  if (password !== confirmPw) return showAlert(message, "The two passwords do not match.");

  const button = document.getElementById("register-btn");
  button.disabled = true;
  button.textContent = "Creating account…";

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, phone } }, // read by the handle_new_user trigger
  });

  if (error) {
    showAlert(message, error.message);
    button.disabled = false;
    button.textContent = "Create account";
    return;
  }

  if (data.session) {
    // "Confirm email" is off in Supabase, so the user is logged in straight away
    window.location.href = "products.html";
  } else {
    showAlert(message, "Account created. Please check your email to confirm it, then log in.", "ok");
    button.textContent = "Account created";
  }
});
