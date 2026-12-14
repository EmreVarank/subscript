// ─── Klip Verileri & Vitrin ──────────────────────────────────────────────────
const defaultClips = [
  { title: "Breaking Bad", level: "B2", youtubeId: "MPYlxeG-8_w" },
  { title: "Sons of Anarchy", level: "B1", youtubeId: "661f6PkKOL0" },
  { title: "The Office", level: "B1", youtubeId: "gO8N3L_aERg" },
  { title: "Game of Thrones", level: "B2", youtubeId: "oUjaljMMy2M" },
  { title: "The Godfather", level: "C1", youtubeId: "4m8f8dLa_ig" }
];

let landingAuthenticated = false;
const clipGrid = document.getElementById("landingClipGrid");
const count = document.getElementById("heroClipCount");

const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

const feature = document.getElementById("featuredClip");
const featureImage = document.getElementById("featureImage");
const previousClips = document.getElementById("previousClips");
const nextClips = document.getElementById("nextClips");
const clipSlug = clip => clip.id || clip.title.toLowerCase().replaceAll(" ", "-");
let previewId = "the-office";

function updateClipNavigation() {
  const max = clipGrid.scrollWidth - clipGrid.clientWidth;
  previousClips.disabled = clipGrid.scrollLeft <= 1;
  nextClips.disabled = clipGrid.scrollLeft >= max - 1;
}

function slideClips(direction) {
  const cards = clipGrid.children;
  if (cards.length < 2) return;
  const stride = cards[1].offsetLeft - cards[0].offsetLeft;
  const visible = Math.max(1, Math.round(clipGrid.clientWidth / stride));
  clipGrid.scrollBy({ left: direction * visible * stride });
}
previousClips.onclick = () => slideClips(-1);
nextClips.onclick = () => slideClips(1);
clipGrid.addEventListener("scroll", updateClipNavigation);
new ResizeObserver(updateClipNavigation).observe(clipGrid);

function renderLibrary(libraryClips, trialId) {
  const trial = libraryClips.find(c => clipSlug(c) === trialId) || libraryClips[0];
  previewId = clipSlug(trial);
  featureImage.hidden = false;
  featureImage.onerror = () => {
    if (featureImage.src.endsWith("/maxresdefault.jpg")) {
      featureImage.src = featureImage.src.replace("/maxresdefault.jpg", "/mqdefault.jpg");
    } else {
      featureImage.hidden = true;
    }
  };
  featureImage.src = `https://img.youtube.com/vi/${trial.youtubeId}/maxresdefault.jpg`;
  document.getElementById("featureTitle").textContent = trial.title;
  feature.dataset.level = trial.level || "B1";
  updateFeaturedLink();

  // Put the featured scene last so it doesn't repeat in the first row.
  const ordered = [...libraryClips.filter(c => c !== trial), trial];
  clipGrid.innerHTML = ordered.map(clip => {
    const slug = clipSlug(clip);
    const seconds = Math.round(clip.durationSeconds);
    const duration = seconds ? `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}` : "";
    return `
      <a class="landing-clip" href="/ogren?data=${encodeURIComponent(slug)}">
        <div class="cover">
          <span aria-hidden="true">${escapeHtml(clip.title.slice(0,1))}</span>
          <img src="https://img.youtube.com/vi/${escapeHtml(clip.youtubeId)}/mqdefault.jpg" alt="" loading="lazy">
          ${duration ? `<time>${duration}</time>` : ""}
        </div>
        <div class="clip-name"><strong>${escapeHtml(clip.title)}</strong><small>${escapeHtml(clip.level || "B1")}</small></div>
      </a>
    `;
  }).join("");
  count.textContent = libraryClips.length + " klip";
  updateClipNavigation();
}

function updateFeaturedLink() {
  feature.href = landingAuthenticated ? "/ogren?data=" + encodeURIComponent(previewId) : "/dene";
  document.getElementById("featureMeta").textContent =
    feature.dataset.level + (landingAuthenticated ? " · Klibi aç" : " · Denemeyi başlat");
}

clipGrid.addEventListener("error", event => {
  if (event.target.matches("img")) event.target.hidden = true;
}, true);

const menu = document.getElementById("menuToggle");
function toggleMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  document.getElementById("siteMenu").classList.toggle("expanded", open);
}
menu.onclick = () => toggleMenu(menu.getAttribute("aria-expanded") !== "true");
document.addEventListener("click", event => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    toggleMenu(false);
    menu.focus();
  }
});

// A single accessible field supports typing, paste and mobile keyboards.
const sample = document.getElementById("sample");
const answer = document.getElementById("answer");
const letters = sample.querySelectorAll(".letters span");
const result = document.getElementById("result");
const listen = document.getElementById("listen");
const word = "train";
let revealed = 0;
function drawAnswer() {
  const cleaned = answer.value.toLowerCase().replace(/[^a-z]/g, "");
  if (answer.value !== cleaned) answer.value = cleaned;
  letters.forEach((letter, i) => {
    letter.textContent = answer.value[i] || "";
    letter.classList.toggle("next", i === answer.value.length);
  });
  sample.classList.remove("correct");
  result.textContent = "";
}
answer.oninput = drawAnswer;
drawAnswer();
document.getElementById("hint").onclick = () => {
  revealed = Math.min(revealed + 1, word.length);
  answer.value = word.slice(0, revealed) + answer.value.slice(revealed);
  drawAnswer();
  answer.focus();
};
sample.onsubmit = event => {
  event.preventDefault();
  const correct = answer.value === word;
  sample.classList.toggle("correct", correct);
  result.textContent = correct ? "Doğru! “The train is coming.” — Tren geliyor." :
    answer.value.length < word.length ? "Beş harfi de tamamla." : "Tekrar dinle veya ipucu al.";
  if (!correct) {
    answer.focus();
    answer.select();
  }
};
listen.onclick = () => {
  const fallback = () => { result.textContent = "Ses kullanılamıyor. Türkçe ipucu — Tren geliyor."; };
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return fallback();
  const speech = new SpeechSynthesisUtterance("The train is coming.");
  speech.lang = "en-US";
  speech.rate = 0.85;
  listen.disabled = true;
  const reset = () => { listen.disabled = false; };
  const timeout = setTimeout(() => { reset(); fallback(); }, 6000);
  speech.onend = () => { clearTimeout(timeout); reset(); };
  speech.onerror = () => { clearTimeout(timeout); reset(); fallback(); };
  speechSynthesis.speak(speech);
};

renderLibrary(defaultClips, previewId);

fetch("/api/clips")
  .then((response) => response.ok ? response.json() : null)
  .then((data) => {
    if (data?.clips?.length) {
      renderLibrary(data.clips, data.trialClipId);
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
const landingGoogleBtn = document.getElementById("landingGoogleBtn");

let authMode = "login"; // "login" | "register"
const verificationForm = document.getElementById("verificationForm");
const verificationError = document.getElementById("verificationError");
const resendCodeBtn = document.getElementById("resendCodeBtn");

let verificationEmail = "";

function showVerification(email = "") {
  verificationEmail = email;
  authForm.hidden = true;
  verificationForm.hidden = false;
  document.querySelector(".landing-auth-tabs").hidden = true;
  document.querySelector(".landing-auth-divider").hidden = true;
  landingGoogleBtn.hidden = true;
  document.getElementById("landingAuthFooter").hidden = true;
  authModalTitle.textContent = "E-postanı doğrula.";
  authModalSubtitle.textContent = verificationEmail
    ? `${verificationEmail} adresine gönderdiğimiz 6 haneli kodu gir.`
    : "E-postana gönderdiğimiz 6 haneli kodu gir.";
  verificationError.classList.remove("visible");
  document.getElementById("verificationCode").value = "";
  document.getElementById("verificationCode").focus();
}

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

document.querySelectorAll("[data-trial]").forEach(btn => {
  btn.onclick = () => location.assign(landingAuthenticated ? "/ogren" : "/dene");
});

function updateLandingAuthButton() {
  const button = document.getElementById("landingLoginBtn");
  if (landingAuthenticated) {
    button.innerHTML = 'Öğrenmeye git <span>↗</span>';
    button.onclick = () => { window.location.href = "/ogren"; };
    document.querySelectorAll("[data-trial]").forEach(btn => btn.textContent = "Devam et →");
    document.querySelectorAll(".landing-footer [data-auth-trigger]").forEach(btn => btn.hidden = true);
    document.querySelector(".trial-info").hidden = true;
    document.querySelector(".nav-account [data-auth-trigger]").hidden = true;
    updateFeaturedLink();
  } else {
    button.onclick = () => location.assign("/dene");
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

let afterAuth = "/ogren";
document.addEventListener("click", event => {
  const link = event.target.closest('a[href^="/ogren"], a[href="/settings/account"]');
  if (!link || landingAuthenticated || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (new URL(link.href).searchParams.get("data") === previewId) {
    location.assign("/dene");
    return;
  }
  openAuthModal("login", link.pathname + link.search);
});

function setAuthFieldError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg || "";
  el.closest(".landing-form-group").querySelector("input").setAttribute("aria-invalid", String(Boolean(msg)));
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
  
  tabLogin.disabled = tabRegister.disabled = authSwitchModeBtn.disabled = busy;
  if (authForm) {
    authForm.querySelectorAll("input, button").forEach((el) => {
      if (el !== togglePasswordBtn) el.disabled = busy;
    });
  }
}

function setAuthMode(mode) {
  if (mode !== authMode) inputPassword.value = "";
  authMode = mode;
  if (verificationForm) verificationForm.hidden = true;
  if (authForm) authForm.hidden = false;
  document.querySelector(".landing-auth-tabs").hidden = false;
  document.querySelector(".landing-auth-divider").hidden = false;
  if (landingGoogleBtn) landingGoogleBtn.hidden = false;
  document.getElementById("landingAuthFooter").hidden = false;
  const isRegister = mode === "register";

  inputPassword.autocomplete = isRegister ? "new-password" : "current-password";
  inputPassword.placeholder = isRegister ? "En az 8 karakter" : "";
  inputPassword.type = "password";
  togglePasswordBtn.setAttribute("aria-label", "Şifreyi göster");
  togglePasswordBtn.setAttribute("aria-pressed", "false");
  tabLogin.setAttribute("aria-pressed", String(!isRegister));
  tabRegister.setAttribute("aria-pressed", String(isRegister));
  if (tabLogin) tabLogin.classList.toggle("active", !isRegister);
  if (tabRegister) tabRegister.classList.toggle("active", isRegister);
  if (groupName) groupName.hidden = false;
  const groupEmail = document.getElementById("groupEmail");
  if (groupEmail) groupEmail.hidden = !isRegister;
  const forgotPasswordLink = document.getElementById("forgotPasswordLink");
  if (forgotPasswordLink) forgotPasswordLink.hidden = isRegister;

  if (authModalTitle) {
    authModalTitle.textContent = isRegister ? "Hesabını oluştur" : "Tekrar hoş geldin!";
  }
  if (authModalSubtitle) {
    authModalSubtitle.textContent = isRegister
      ? "İlerlemeni kaydet ve çalışma serini başlat."
      : "Giriş yap ve kaldığın sahneden devam et.";
  }
  if (afterAuth === "/ogren?trial") {
    authModalTitle.textContent = "İki parçayı tamamladın!";
    authModalSubtitle.textContent = "3. parçaya geçmek ve ilerlemeni kaydetmek için giriş yap veya ücretsiz hesap oluştur.";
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

function openAuthModal(mode = "login", destination = "/ogren") {
  if (landingAuthenticated) {
    window.location.href = destination;
    return;
  }
  afterAuth = destination;
  if (!authBackdrop) return;
  if (authForm) authForm.reset();
  setAuthMode(mode);
  authBackdrop.showModal();
  authBackdrop.scrollTop = 0;
  inputName.focus({ preventScroll: true });
}

function closeAuthModal() {
  authBackdrop.close();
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
    togglePasswordBtn.setAttribute("aria-label", isPass ? "Şifreyi gizle" : "Şifreyi göster");
    togglePasswordBtn.setAttribute("aria-pressed", String(isPass));
  });
}

if (verificationForm) {
  verificationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = verificationForm.querySelector('button[type="submit"]');
    button.disabled = true;
    verificationError.classList.remove("visible");
    try {
      const response = await fetch("/api/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: inputName.value.trim(), code: document.getElementById("verificationCode").value.trim() })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Doğrulama başarısız.");
      if (data.user?.name) localStorage.setItem("subscript_name", data.user.name);
      window.location.href = afterAuth;
    } catch (error) {
      verificationError.textContent = error.message || "Doğrulama başarısız.";
      verificationError.classList.add("visible");
    } finally {
      button.disabled = false;
    }
  });
}

if (resendCodeBtn) {
  resendCodeBtn.addEventListener("click", async () => {
    resendCodeBtn.disabled = true;
    verificationError.classList.remove("visible");
    try {
      const response = await fetch("/api/auth/resend-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: inputName.value.trim(), password: inputPassword.value })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Kod gönderilemedi.");
      authModalSubtitle.textContent = verificationEmail
        ? `Yeni kod ${verificationEmail} adresine gönderildi.`
        : "Yeni kod e-posta adresine gönderildi.";
    } catch (error) {
      verificationError.textContent = error.message || "Kod gönderilemedi.";
      verificationError.classList.add("visible");
    } finally {
      resendCodeBtn.disabled = false;
    }
  });
}

// Kapatma butonları & dış tıklama
if (closeAuthModalBtn) closeAuthModalBtn.addEventListener("click", closeAuthModal);
if (authBackdrop) {
  authBackdrop.addEventListener("click", (e) => {
    if (e.target === authBackdrop) closeAuthModal();
  });
}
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
      authForm.querySelector('[aria-invalid="true"]')?.focus();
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
        if (data.verificationRequired) { showVerification(); return; }
        throw new Error(data.error || "İşlem tamamlanamadı. Lütfen tekrar deneyin.");
      }

      if (data.verificationRequired) {
        sessionStorage.setItem("subscript_is_new_user", "1");
        showVerification(email);
        return;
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
      window.location.href = afterAuth;
    } catch (err) {
      setAuthSubmitError(err.message || "Giriş yapılamadı.");
    } finally {
      setAuthBusy(false);
    }
  });
}

// Google Sign-In düğmesi One Tap bildirimi yerine hesap seçimi penceresi açar.
async function setupLandingGoogleButton() {
  if (!landingGoogleBtn) return;
  try {
    const cfgRes = await fetch("/api/config/auth");
    const cfg = cfgRes.ok ? await cfgRes.json() : null;
    const googleClientId = cfg?.googleClientId || "";
    if (!googleClientId) return;

    for (let attempt = 0; attempt < 60 && !window.google?.accounts?.id; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!window.google?.accounts?.id) throw new Error("Google giriş hizmeti yüklenemedi.");

    google.accounts.id.initialize({
      client_id: googleClientId,
      auto_select: false,
      ux_mode: "redirect",
      login_uri: `${window.location.origin}/api/auth/google/redirect`,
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
          window.location.href = afterAuth;
        } catch (err) {
          setAuthSubmitError(err.message || "Google girişi başarısız.");
        } finally {
          setAuthBusy(false);
        }
      }
    });
    let renderedWidth = 0;
    const render = () => {
      const width = Math.min(400, landingGoogleBtn.clientWidth);
      if (!width || width === renderedWidth) return;

      landingGoogleBtn.replaceChildren();
      google.accounts.id.renderButton(landingGoogleBtn, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "center",
        width,
        locale: "tr"
      });
      renderedWidth = width;
    };
    render();
    new ResizeObserver(render).observe(landingGoogleBtn);
  } catch (err) {
    console.error("Google giriş düğmesi hazırlanamadı:", err);
  }
}
setupLandingGoogleButton();

const params = new URLSearchParams(window.location.search);
if (params.has("register") || params.has("login")) {
  openAuthModal(params.has("register") ? "register" : "login", params.has("trial") ? "/ogren?trial" : "/ogren");
  history.replaceState(null, "", "/");
}
