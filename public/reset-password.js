const token = new URLSearchParams(window.location.search).get("token");
const requestForm = document.getElementById("request-form");
const resetForm = document.getElementById("reset-form");
const message = document.getElementById("message");

if (token) {
  requestForm.hidden = true;
  resetForm.hidden = false;
  document.getElementById("title").textContent = "Yeni şifreni belirle";
  document.getElementById("description").textContent = "En az 8 karakterli yeni bir şifre seç.";
  history.replaceState(null, "", "/reset-password");
}

async function submit(form, endpoint, body) {
  const button = form.querySelector("button");
  button.disabled = true;
  message.textContent = "";
  message.classList.remove("error");
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "İşlem tamamlanamadı.");
    message.textContent = result.message || "Şifren güncellendi. Yeni şifrenle giriş yapabilirsin.";
    if (form === resetForm) form.hidden = true;
  } catch (error) {
    message.classList.add("error");
    message.textContent = error.message || "Bağlantı kurulamadı. Tekrar dene.";
  } finally {
    button.disabled = false;
  }
}

requestForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submit(requestForm, "/api/auth/forgot-password", { email: document.getElementById("email").value.trim() });
});

resetForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const password = document.getElementById("password").value;
  if (password !== document.getElementById("confirmation").value) {
    message.classList.add("error");
    message.textContent = "Şifreler eşleşmiyor.";
    return;
  }
  submit(resetForm, "/api/auth/reset-password", { token, password });
});
