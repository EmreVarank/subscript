// ─── Klip Verileri & Vitrin ──────────────────────────────────────────────────
const defaultClips = [
  { title: "Breaking Bad", level: "B2", youtubeId: "MPYlxeG-8_w" },
  { title: "Sons of Anarchy", level: "B1", youtubeId: "661f6PkKOL0" },
  { title: "The Office", level: "B1", youtubeId: "gO8N3L_aERg" },
  { title: "Game of Thrones", level: "B2", youtubeId: "oUjaljMMy2M" },
  { title: "The Godfather", level: "C1", youtubeId: "4m8f8dLa_ig" }
];

let clips = [...defaultClips];
const backdrop = document.getElementById("landingBackdrop");
const previewImage = document.getElementById("heroPreviewImage");
const previewMeta = document.getElementById("heroPreviewMeta");
const clipGrid = document.getElementById("landingClipGrid");
const count = document.getElementById("heroClipCount");
let current = 0;
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

function renderLibrary(libraryClips) {
  if (!clipGrid) return;
  clipGrid.innerHTML = libraryClips.map((clip, index) => `
    <a class="landing-clip" href="/ogren?data=${encodeURIComponent(clip.id || clip.title)}">
      <span class="landing-clip-index">${String(index + 1).padStart(2, "0")}</span>
      <img src="https://img.youtube.com/vi/${escapeHtml(clip.youtubeId)}/mqdefault.jpg" alt="${escapeHtml(clip.title)}" loading="lazy" />
      <div><strong>${escapeHtml(clip.title)}</strong><small>${escapeHtml(clip.level || "B1")} · Dinleme pratiği</small></div>
    </a>
  `).join("");
}

function showClip() {
  if (!backdrop || !clips.length) return;
  const clip = clips[current % clips.length];
  backdrop.style.backgroundImage = `url("https://img.youtube.com/vi/${clip.youtubeId}/maxresdefault.jpg")`;
  if (previewImage) {
    previewImage.src = `https://img.youtube.com/vi/${clip.youtubeId}/maxresdefault.jpg`;
    previewImage.alt = `${clip.title} örnek klibi`;
  }
  if (previewMeta) previewMeta.textContent = `${clip.level || "B1"} · ${String(clip.title || "ÖRNEK KLİP").toUpperCase()}`;
  current += 1;
}

if (count) count.textContent = clips.length;
showClip();
renderLibrary(clips);

fetch("/api/clips")
  .then((response) => response.ok ? response.json() : null)
  .then((data) => {
    if (data?.clips?.length) {
      clips = data.clips;
      if (count) count.textContent = clips.length;
      current = 0;
      showClip();
      renderLibrary(clips);
    }
  })
  .catch(() => {});

// ─── Auth Modal (Giriş Yap & Kayıt Ol) ────────────────────────────────────────
const authBackdrop = document.getElementById("landingAuthBackdrop");
const authForm = document.getElementById("landingAuthForm");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
const groupName = document.getElementById("groupName");
const inputName = document.getElementById("authName");
const inputEmail = document.getElementById("authEmail");
const inputPassword = document.getElementById("authPassword");
const inputRemember = document.getElementById("authRemember");
const togglePasswordBtn = document.getElementById("togglePasswordBtn");
const authSubmitBtn = document.getElementById("authSubmitBtn");
const authSubmitText = document.getElementById("authSubmitText");
const authSubmitError = document.getElementById("authSubmitError");
const authModalTitle = document.getElementById("authModalTitle");
const authModalSubtitle = document.getElementById("authModalSubtitle");
const authPromptText = document.getElementById("authPromptText");
const authSwitchModeBtn = document.getElementById("authSwitchModeBtn");
const closeAuthModalBtn = document.getElementById("closeAuthModal");
const landingLoginBtn = document.getElementById("landingLoginBtn");
const landingGoogleBtn = document.getElementById("landingGoogleBtn");

let authMode = "login"; // "login" | "register"

let landingAuthenticated = false;

const billingInputs = document.querySelectorAll('input[name="billingPeriod"]');
const proPrice = document.getElementById("proPrice");
const proPeriod = document.getElementById("proPeriod");
const proBillingNote = document.getElementById("proBillingNote");
const proCheckoutBtn = document.getElementById("proCheckoutBtn");
let landingToastTimer;

function showLandingToast(message, type = "error", action) {
  const region = document.getElementById("landingToastRegion");
  if (!region) return;
  const isError = type === "error";
  const icon = isError
    ? `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m0 3.75h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"/></svg>`
    : `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5"/></svg>`;
  const toast = document.createElement("div");
  toast.className = `landing-toast ${isError ? "is-error" : "is-success"}`;
  toast.setAttribute("role", isError ? "alert" : "status");
  toast.innerHTML = `<span class="landing-toast-icon">${icon}</span><div class="landing-toast-copy"><strong>${isError ? "Ödeme başlatılamadı" : "Tamamlandı"}</strong><p></p><div class="landing-toast-actions"></div></div><button type="button" class="landing-toast-dismiss" aria-label="Bildirimi kapat">×</button>`;
  toast.querySelector("p").textContent = message;
  const dismiss = () => {
    toast.classList.add("is-hiding");
    window.setTimeout(() => { if (region.contains(toast)) region.hidden = true; }, 180);
  };
  toast.querySelector(".landing-toast-dismiss").addEventListener("click", dismiss);
  if (action?.label && typeof action.onClick === "function") {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => { dismiss(); action.onClick(); });
    toast.querySelector(".landing-toast-actions").append(button);
  }
  region.replaceChildren(toast);
  region.hidden = false;
  window.clearTimeout(landingToastTimer);
  landingToastTimer = window.setTimeout(() => { if (region.contains(toast)) dismiss(); }, 6000);
}

function updateBillingPeriod(period) {
  const yearly = period === "yearly";
  if (proPrice) proPrice.textContent = yearly ? "799₺" : "99₺";
  if (proPeriod) proPeriod.textContent = yearly ? "/ yıl" : "/ ay";
  if (proBillingNote) proBillingNote.textContent = yearly
    ? "Aylık ödemeye göre %33 tasarruf."
    : "İstediğin zaman iptal edebilirsin.";
  if (proCheckoutBtn) proCheckoutBtn.dataset.plan = yearly ? "pro_yearly" : "pro_monthly";
}

async function startCheckout(plan) {
  if (!landingAuthenticated) {
    sessionStorage.setItem("subscript_pending_checkout", plan);
    openAuthModal("register");
    return;
  }
  try {
    if (proCheckoutBtn) {
      proCheckoutBtn.disabled = true;
      proCheckoutBtn.textContent = "Ödeme hazırlanıyor…";
    }
    const response = await fetch("/api/subscription/create-checkout-session", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan })
    });
    const data = await response.json();
    if (!response.ok || !data.url) throw new Error(data.error || "Ödeme oturumu oluşturulamadı.");
    window.location.href = data.url;
  } catch (error) {
    showLandingToast(error.message || "Ödeme şu anda başlatılamıyor.", "error", { label: "Tekrar dene", onClick: () => startCheckout(plan) });
    if (proCheckoutBtn) proCheckoutBtn.innerHTML = "Pro’ya geç <span>→</span>";
    updateBillingPeriod(document.querySelector('input[name="billingPeriod"]:checked')?.value || "monthly");
  } finally {
    if (proCheckoutBtn) proCheckoutBtn.disabled = false;
  }
}

billingInputs.forEach((input) => input.addEventListener("change", () => updateBillingPeriod(input.value)));
if (proCheckoutBtn) proCheckoutBtn.addEventListener("click", () => startCheckout(proCheckoutBtn.dataset.plan || "pro_monthly"));

function updateLandingAuthButton() {
  const currentButton = document.getElementById("landingLoginBtn");
  if (!currentButton) return;
  currentButton.replaceWith(currentButton.cloneNode(true));
  const button = document.getElementById("landingLoginBtn");
  if (landingAuthenticated) {
    button.innerHTML = 'Öğrenmeye git <span>↗</span>';
    button.addEventListener("click", () => { window.location.href = "/ogren"; });
  } else {
    button.addEventListener("click", () => openAuthModal("login"));
  }
}

updateLandingAuthButton();
fetch("/api/me", { credentials: "same-origin" })
  .then((response) => response.ok ? response.json() : null)
  .then((data) => {
    landingAuthenticated = Boolean(data?.user);
    updateLandingAuthButton();
  })
  .catch(() => updateLandingAuthButton());

// Misafir modundayken korumalı rotalara geçiş yapılmasını engelle (Modal aç)
document.addEventListener("click", (e) => {
  const link = e.target.closest('a[href^="/ogren"], a[href^="/profil"], a[href^="/settings"], a[href^="/ayarlar"], a[href^="/admin"]');
  if (link) {
    // Korumalı rota yetkilendirmesi sunucudaki HttpOnly cookie ile yapılır.
  }
});

function setAuthFieldError(id, msg) {
  const el = document.getElementById(id);
  if (el) el.textContent = msg || "";
}

function setAuthSubmitError(msg) {
  if (!authSubmitError) return;
  if (msg) {
    authSubmitError.textContent = msg;
    authSubmitError.classList.add("visible");
  } else {
    authSubmitError.textContent = "";
    authSubmitError.classList.remove("visible");
  }
}

function setAuthBusy(busy) {
  if (!authSubmitBtn || !authSubmitText) return;
  authSubmitBtn.disabled = busy;
  authSubmitText.textContent = busy 
    ? (authMode === "register" ? "Hesap açılıyor…" : "Giriş yapılıyor…")
    : (authMode === "register" ? "Hesap oluştur" : "Giriş yap");
  
  if (authForm) {
    authForm.querySelectorAll("input, button").forEach((el) => {
      if (el !== togglePasswordBtn) el.disabled = busy;
    });
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === "register";

  if (tabLogin) tabLogin.classList.toggle("active", !isRegister);
  if (tabRegister) tabRegister.classList.toggle("active", isRegister);
  if (groupName) groupName.hidden = false;
  const groupEmail = document.getElementById("groupEmail");
  if (groupEmail) groupEmail.hidden = !isRegister;

  if (authModalTitle) {
    authModalTitle.textContent = isRegister ? "Kendi hesabını oluştur." : "Kaldığın yerden devam et.";
  }
  if (authModalSubtitle) {
    authModalSubtitle.textContent = isRegister
      ? "İlerlemeni kaydetmek için ücretsiz hesabını oluştur."
      : "İlerlemeni ve favori kliplerini kaydetmek için giriş yap.";
  }
  if (authSubmitText) {
    authSubmitText.textContent = isRegister ? "Hesap oluştur" : "Giriş yap";
  }
  if (authPromptText) {
    authPromptText.textContent = isRegister ? "Zaten hesabın var mı?" : "Henüz hesabın yok mu?";
  }
  if (authSwitchModeBtn) {
    authSwitchModeBtn.textContent = isRegister ? "Giriş yap" : "Kayıt ol";
  }

  setAuthFieldError("nameError", "");
  setAuthFieldError("emailError", "");
  setAuthFieldError("passwordError", "");
  setAuthSubmitError("");
}

function openAuthModal(mode = "login") {
  if (!authBackdrop) return;
  if (authForm) authForm.reset();
  setAuthMode(mode);
  if (inputPassword) inputPassword.type = "password";
  if (togglePasswordBtn) togglePasswordBtn.textContent = "Göster";

  authBackdrop.classList.add("open");
  authBackdrop.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";

  window.setTimeout(() => {
    if (mode === "register" && inputName) {
      inputName.focus();
    } else if (inputEmail) {
      inputEmail.focus();
    }
  }, 100);
}

function closeAuthModal() {
  if (!authBackdrop) return;
  authBackdrop.classList.remove("open");
  authBackdrop.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

// Sekmeler & Geçişler
if (tabLogin) tabLogin.addEventListener("click", () => setAuthMode("login"));
if (tabRegister) tabRegister.addEventListener("click", () => setAuthMode("register"));
if (authSwitchModeBtn) {
  authSwitchModeBtn.addEventListener("click", () => {
    setAuthMode(authMode === "login" ? "register" : "login");
  });
}

// Şifre Göster / Gizle
if (togglePasswordBtn && inputPassword) {
  togglePasswordBtn.addEventListener("click", () => {
    const isPass = inputPassword.type === "password";
    inputPassword.type = isPass ? "text" : "password";
    togglePasswordBtn.textContent = isPass ? "Gizle" : "Göster";
  });
}

// Kapatma butonları & dış tıklama
if (closeAuthModalBtn) closeAuthModalBtn.addEventListener("click", closeAuthModal);
if (authBackdrop) {
  authBackdrop.addEventListener("click", (e) => {
    if (e.target === authBackdrop) closeAuthModal();
  });
}
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && authBackdrop?.classList.contains("open")) {
    closeAuthModal();
  }
});

// Sayfadaki "Ücretsiz başla" butonları modalı register modunda açsın
document.querySelectorAll('[data-auth-trigger="register"]').forEach((btn) => {
  btn.addEventListener("click", () => openAuthModal("register"));
});
document.querySelectorAll('[data-auth-trigger="login"]').forEach((btn) => {
  btn.addEventListener("click", () => openAuthModal("login"));
});

// Form Gönderme (Login / Register)
if (authForm) {
  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = inputName ? inputName.value.trim() : "";
    const email = inputEmail ? inputEmail.value.trim() : "";
    const password = inputPassword ? inputPassword.value : "";
    const remember = inputRemember ? inputRemember.checked : true;

    setAuthFieldError("nameError", !name ? "Kullanıcı adını yazmalısın." : "");
    setAuthFieldError("emailError", authMode === "register" && (!email ? "E-posta adresini yaz." : !email.includes("@") ? "Geçerli bir e-posta gir." : ""));
    setAuthFieldError("passwordError", !password ? "Şifreni yaz." : password.length < 8 ? "Şifre en az 8 karakter olmalı." : "");
    setAuthSubmitError("");

    if (!name || !password || password.length < 8 || (authMode === "register" && (!email || !email.includes("@")))) {
      return;
    }

    setAuthBusy(true);
    try {
      const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload = authMode === "register"
        ? { name, email, password, remember }
        : { name, password, remember };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "İşlem tamamlanamadı. Lütfen tekrar deneyin.");
      }

      if (data.user?.name) {
        localStorage.setItem("subscript_name", data.user.name);
      }
      const pendingPlan = sessionStorage.getItem("subscript_pending_checkout");
      if (pendingPlan === "pro_monthly" || pendingPlan === "pro_yearly") {
        sessionStorage.removeItem("subscript_pending_checkout");
        landingAuthenticated = true;
        await startCheckout(pendingPlan);
        return;
      }
      localStorage.setItem("subscript_onboarding_seen", "1");
      if (authMode === "register") {
        sessionStorage.setItem("subscript_is_new_user", "1");
      } else {
        sessionStorage.removeItem("subscript_is_new_user");
      }

      // Yönlendir
      window.location.href = "/ogren";
    } catch (err) {
      setAuthSubmitError(err.message || "Giriş yapılamadı.");
    } finally {
      setAuthBusy(false);
    }
  });
}

// Google Girişi
if (landingGoogleBtn) {
  landingGoogleBtn.addEventListener("click", async () => {
    setAuthSubmitError("");
    setAuthBusy(true);

    try {
      let googleClientId = "";
      try {
        const cfgRes = await fetch("/api/config/auth");
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          googleClientId = cfg?.googleClientId || "";
        }
      } catch {}

      if (googleClientId && window.google?.accounts?.id) {
        google.accounts.id.initialize({
          client_id: googleClientId,
          callback: async (response) => {
            try {
              setAuthBusy(true);
              const gRes = await fetch("/api/auth/google", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ credential: response.credential })
              });
              const gData = await gRes.json();
              if (!gRes.ok) throw new Error(gData.error || "Google girişi başarısız.");

              if (gData.user?.name) localStorage.setItem("subscript_name", gData.user.name);
              localStorage.setItem("subscript_onboarding_seen", "1");
              window.location.href = "/ogren";
            } catch (err) {
              setAuthSubmitError(err.message);
            } finally {
              setAuthBusy(false);
            }
          }
        });
        google.accounts.id.prompt();
        setAuthBusy(false);
        return;
      }

      throw new Error("Google ile giriş henüz yapılandırılmamış. Lütfen e-posta ile giriş yapın.");
    } catch (err) {
      setAuthSubmitError(err.message || "Google girişi başlatılamadı.");
    } finally {
      setAuthBusy(false);
    }
  });
}
