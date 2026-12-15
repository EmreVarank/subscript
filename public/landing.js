// ─── Klip Verileri & Vitrin ──────────────────────────────────────────────────
const defaultClips = [
  { title: "Breaking Bad", level: "B2", youtubeId: "MPYlxeG-8_w" },
  { title: "Sons of Anarchy", level: "B1", youtubeId: "661f6PkKOL0" },
  { title: "The Office", level: "B1", youtubeId: "gO8N3L_aERg" },
  { title: "Game of Thrones", level: "B2", youtubeId: "oUjaljMMy2M" },
  { title: "The Godfather", level: "C1", youtubeId: "4m8f8dLa_ig" }
];


const backdrop = document.getElementById("landingBackdrop");
const previewImage = document.getElementById("heroPreviewImage");
const previewMeta = document.getElementById("heroPreviewMeta");
const clipGrid = document.getElementById("landingClipGrid");
const count = document.getElementById("heroClipCount");

let previewId = "the-office";
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const prevClip = document.getElementById("clipPrev");
const nextClip = document.getElementById("clipNext");
const reelTrack = document.querySelector(".reel-track");
let activeClip = -1;
let activeFrame = -1;
let clipCount = 0;

function logicalClip(frame) {
  return (frame - 1 + clipCount) % clipCount;
}

function markClip(frame) {
  if (frame === activeFrame || !clipGrid.children[frame]) return;
  clipGrid.children[activeFrame]?.classList.remove("in-frame");
  activeFrame = frame;
  activeClip = logicalClip(frame);
  const card = clipGrid.children[frame];
  card.classList.add("in-frame");
  document.getElementById("clipNumber").textContent = String(activeClip + 1).padStart(2, "0");
  reelTrack.style.setProperty("--position", activeClip);
  prevClip.disabled = nextClip.disabled = clipCount < 2;
}

function centerClip(frame, animate = true) {
  const card = clipGrid.children[frame];
  if (!card) return;
  const left = card.offsetLeft - (clipGrid.clientWidth - card.offsetWidth) / 2;
  clipGrid.scrollTo({ left, behavior: animate && !reducedMotion.matches ? "smooth" : "instant" });
  if (!animate) markClip(frame);
}

prevClip.onclick = () => centerClip(activeFrame - 1);
nextClip.onclick = () => centerClip(activeFrame + 1);
function clipStep() {
  const [first, second] = clipGrid.children;
  return second ? second.offsetLeft - first.offsetLeft : 0;
}

// Restoring snap during a smooth scroll jumps back to the previously snapped card.
let snapTimer;
function restoreSnapWhenIdle() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => {
    if (reelDrag) return;
    if (clipCount > 1 && (activeFrame === 0 || activeFrame === clipCount + 1)) {
      const frame = activeFrame === 0 ? clipCount : 1;
      clipGrid.classList.add("settling");
      centerClip(frame, false);
    }
    clipGrid.classList.remove("settling");
  }, 180);
}

clipGrid.addEventListener("scroll", () => {
  if (!reelDrag) restoreSnapWhenIdle();
  const step = clipStep();
  if (step) markClip(Math.max(0, Math.min(clipCount + 1, Math.round(clipGrid.scrollLeft / step))));
}, { passive: true });
// Touch and trackpads keep the browser's native scrolling and snap behavior.
let reelDrag = null;
let dragged = false;
clipGrid.addEventListener("pointerdown", event => {
  if (!event.isPrimary) return;
  dragged = false;
  if (event.pointerType !== "mouse" || event.button !== 0 || clipGrid.children.length < 2) return;
  reelDrag = { id: event.pointerId, x: event.clientX, left: clipGrid.scrollLeft, frame: activeFrame };
  const target = event.target.closest(".landing-clip") || clipGrid;
  target.setPointerCapture(event.pointerId);
});
clipGrid.addEventListener("pointermove", event => {
  if (event.pointerId !== reelDrag?.id) return;
  const distance = reelDrag.x - event.clientX;
  if (!dragged) {
    if (Math.abs(distance) < 6) return;
    dragged = true;
    clipGrid.classList.add("dragging");
  }
  clipGrid.scrollLeft = reelDrag.left + distance;
});
clipGrid.addEventListener("lostpointercapture", event => {
  if (event.pointerId !== reelDrag?.id) return;
  const { left, frame } = reelDrag;
  reelDrag = null;
  if (!dragged) return;
  const distance = clipGrid.scrollLeft - left;
  const step = clipStep();
  const nearest = step ? Math.round(clipGrid.scrollLeft / step) : frame;
  const target = nearest === frame && Math.abs(distance) >= Math.min(60, step * .18)
    ? frame + Math.sign(distance) : nearest;
  clipGrid.classList.replace("dragging", "settling");
  restoreSnapWhenIdle();
  centerClip(Math.max(0, Math.min(target, clipCount + 1)));
});
clipGrid.addEventListener("click", event => {
  if (!dragged || event.detail === 0) return;
  event.preventDefault();
  event.stopPropagation();
}, true);

clipGrid.addEventListener("focusin", event => {
  const card = event.target.closest(".landing-clip");
  if (card?.matches(":focus-visible")) centerClip(Number(card.dataset.frame));
});
clipGrid.addEventListener("keydown", event => {
  if (!["ArrowLeft","ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const frame = activeFrame + (event.key === "ArrowRight" ? 1 : -1);
  centerClip(frame);
  clipGrid.children[frame]?.focus({preventScroll:true});
});
new ResizeObserver(() => centerClip(activeFrame, false)).observe(clipGrid);
clipGrid.addEventListener("error", event => {
  const img = event.target;
  if (img.tagName !== "IMG") return;
  if (img.src.endsWith("/maxresdefault.jpg")) img.src = img.src.replace("maxresdefault", "mqdefault");
  else img.hidden = true;
}, true);

function renderLibrary(libraryClips) {
  clipCount = libraryClips.length;
  const cards = libraryClips.map((clip, index) => {
    const id = clip.id || clip.title.toLowerCase().replaceAll(" ", "-");
    const seconds = Math.round(clip.durationSeconds);
    const duration = seconds ? ` · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}` : "";
    const parts = clip.groupCount ? ` · ${Number(clip.groupCount)} parça` : "";
    return `<a class="landing-clip" draggable="false" data-index="${index}" data-clip="${escapeHtml(id)}" href="/ogren?data=${encodeURIComponent(id)}">
      <img src="https://img.youtube.com/vi/${escapeHtml(clip.youtubeId)}/maxresdefault.jpg" alt="" loading="lazy" draggable="false">
      ${id === previewId ? '<span class="trial-label">İlk 2 parçayı ücretsiz dene</span>' : ""}
      <div class="clip-caption">
        <div><strong>${escapeHtml(clip.title)}</strong><small>${escapeHtml(clip.level || "")}${duration}${parts}</small></div>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
      </div>
    </a>`;
  });
  clipGrid.innerHTML = clipCount > 1 ? [cards.at(-1), ...cards, cards[0]].join("") : cards.join("");
  [...clipGrid.children].forEach((card, frame) => {
    card.dataset.frame = frame;
    if (clipCount > 1 && (frame === 0 || frame === clipCount + 1)) {
      card.setAttribute("aria-hidden", "true");
      card.tabIndex = -1;
    }
  });
  activeClip = activeFrame = -1;
  document.getElementById("clipTotal").textContent = String(libraryClips.length).padStart(2, "0");
  reelTrack.style.setProperty("--count", libraryClips.length);
  const index = libraryClips.findIndex(clip => clip.id === previewId);
  centerClip(Math.max(0, index) + (clipCount > 1 ? 1 : 0), false);
}

// The static example is the first exercise in the bundled The Office clip.
function showExample(catalog) {
  const example = catalog.find(clip => clip.id === "the-office" && clip.youtubeId === "gO8N3L_aERg");
  previewImage.closest("aside").hidden = !example;
  if (!example) {
    backdrop.style.backgroundImage = "none";
    return;
  }
  previewMeta.textContent = [example.level, example.title].filter(Boolean).join(" · ");
  const seconds = Math.round(example.durationSeconds);
  document.getElementById("heroDuration").textContent = seconds
    ? [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":") : "";
}

backdrop.style.backgroundImage = `url("${previewImage.src}")`;
renderLibrary(defaultClips);
fetch("/api/clips")
  .then(response => response.ok ? response.json() : null)
  .then(data => {
    if (!data?.clips?.length) return;
    previewId = data.trialClipId;
    count.textContent = data.clips.length;
    showExample(data.clips);
    renderLibrary(data.clips);
    const available = [...new Set(data.clips.map(clip => clip.level).filter(Boolean))].sort();
    const names = new Intl.ListFormat("tr").format(available);
    document.querySelectorAll("[data-catalog-levels]").forEach(el => {
      el.textContent = names ? `Şu an kitaplıkta ${names} klipleri var.` : "Klipleri kitaplıkta inceleyebilirsin.";
    });
    levels.forEach(btn => { btn.hidden = !available.includes(btn.textContent); });
    const first = [...levels].find(btn => !btn.hidden);
    if (!first) studio.hidden = true;
    else if (!available.includes(sampleLevel)) chooseSample(first.textContent);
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
// Keep session persistence opt-in when using the archived form.
inputRemember.defaultChecked = false;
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
  clipGrid.classList.toggle("guest", !landingAuthenticated);
  document.querySelector(".landing-hero-note").hidden = landingAuthenticated;
  landingLoginBtn.hidden = landingAuthenticated;
  if (landingAuthenticated) {
    document.getElementById("heroStartBtn").innerHTML = 'Öğrenmeye git <span>→</span>';
  }
}

landingLoginBtn.onclick = () => openAuthModal("login");
document.getElementById("heroStartBtn").onclick = () => location.assign(landingAuthenticated ? "/ogren" : "/dene");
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
  if (verificationForm) verificationForm.hidden = true;
  if (authForm) authForm.hidden = false;
  document.querySelector(".landing-auth-tabs").hidden = false;
  document.querySelector(".landing-auth-divider").hidden = false;
  if (landingGoogleBtn) landingGoogleBtn.hidden = false;
  document.getElementById("landingAuthFooter").hidden = false;
  const isRegister = mode === "register";

  if (tabLogin) tabLogin.classList.toggle("active", !isRegister);
  if (tabRegister) tabRegister.classList.toggle("active", isRegister);
  if (groupName) groupName.hidden = false;
  const groupEmail = document.getElementById("groupEmail");
  if (groupEmail) groupEmail.hidden = !isRegister;
  const forgotPasswordLink = document.getElementById("forgotPasswordLink");
  if (forgotPasswordLink) forgotPasswordLink.hidden = isRegister;

  if (authModalTitle) {
    authModalTitle.textContent = isRegister ? "Kendi hesabını oluştur." : "Kaldığın yerden devam et.";
  }
  if (authModalSubtitle) {
    authModalSubtitle.textContent = isRegister
      ? "İlerlemeni kaydetmek için ücretsiz hesabını oluştur."
      : "İlerlemeni ve favori kliplerini kaydetmek için giriş yap.";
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
  if (landingAuthenticated) return location.assign(destination);
  afterAuth = destination;
  if (!authBackdrop) return;
  stopListening();
  if (authForm) authForm.reset();
  setAuthMode(mode);
  authBackdrop.querySelector(".landing-auth-content").scrollTop = 0;
  if (inputPassword) inputPassword.type = "password";
  if (togglePasswordBtn) {
    togglePasswordBtn.setAttribute("aria-label", "Şifreyi göster");
    togglePasswordBtn.setAttribute("aria-pressed", "false");
  }

  authBackdrop.classList.add("open");
  authBackdrop.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";

  window.setTimeout(() => {
    if (authBackdrop.classList.contains("open") && !authForm.hidden) {
      inputName?.focus({ preventScroll: true });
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
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && authBackdrop?.classList.contains("open")) {
    closeAuthModal();
  }
});

// Keep account links separate from the two-part guest trial.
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

// Original variations on one situation. Audio starts only on explicit play.
const samples = {
  B1: ["By the time I got to the station, the train had already left.", "İstasyona vardığımda tren çoktan kalkmıştı."],
  B2: ["If I’d left home a little earlier, I would have caught the train.", "Evden biraz daha erken çıksaydım trene yetişirdim."],
  C1: ["Had it not been for a last-minute change of platform, I’d have made it.", "Son anda peron değişmeseydi trene yetişirdim."]
};
const studio = document.querySelector(".listening-studio");
const levels = studio.querySelectorAll(".level-selector button");
const playSample = document.getElementById("playSample");
const voice = window.speechSynthesis;
let sampleLevel = "B1";
let utterance;
let speechTimer;
const sampleLine = document.getElementById("levelLine");
const sampleButtonLabel = playSample.querySelector("span");
let englishVoice;

function updateVoice() {
  const voices = voice?.getVoices().filter(v => /^en(-|_|$)/i.test(v.lang)) || [];
  englishVoice = voices.find(v => v.lang === "en-US") || voices[0];
  if (!studio.classList.contains("listening")) {
    sampleButtonLabel.textContent = englishVoice ? "Dinle" : "Takip et";
  }
}
voice?.addEventListener("voiceschanged", updateVoice);
updateVoice();

function finishListening() {
  clearTimeout(speechTimer);
  utterance = null;
  studio.classList.remove("listening");
  sampleLine.querySelector(".current-word")?.classList.remove("current-word");
  updateVoice();
}

function stopListening() {
  if (!studio.classList.contains("listening")) return;
  const speaking = Boolean(utterance);
  finishListening();
  if (speaking) voice.cancel();
}

function chooseSample(level) {
  stopListening();
  sampleLevel = level;
  levels.forEach(btn => btn.setAttribute("aria-pressed", btn.textContent === level));
  const [line, translation] = samples[level];
  sampleLine.replaceChildren();
  for (const word of line.split(" ")) {
    const span = document.createElement("span");
    span.textContent = word;
    if (sampleLine.childElementCount) sampleLine.append(" ");
    sampleLine.append(span);
  }
  document.getElementById("levelTranslation").textContent = translation;
  document.getElementById("recordLevel").textContent = level;
}

levels.forEach(btn => btn.onclick = () => {
  if (btn.textContent === sampleLevel) return;
  chooseSample(btn.textContent);
  if (!reducedMotion.matches) {
    document.getElementById("levelSample").animate(
      [{ opacity:0, transform:"translateY(7px)" }, { opacity:1, transform:"none" }], { duration:320, easing:"ease-out" }
    );
    studio.querySelector(".record-label").animate(
      [{ transform:"rotate(-90deg)" }, { transform:"rotate(0)" }], { duration:500, easing:"ease-out" }
    );
  }
});
chooseSample(sampleLevel);

// Browsers without an English voice can still play the sentence word by word.
function followText() {
  clearTimeout(speechTimer);
  utterance = null;
  let index = 0;
  function advance() {
    const word = sampleLine.children[index++];
    sampleLine.querySelector(".current-word")?.classList.remove("current-word");
    if (!word) return finishListening();
    word.classList.add("current-word");
    speechTimer = setTimeout(advance, 290 + word.textContent.length * 40);
  }
  advance();
}

playSample.onclick = () => {
  if (studio.classList.contains("listening")) return stopListening();
  sampleButtonLabel.textContent = "Durdur";
  studio.classList.add("listening");
  if (!englishVoice || !window.SpeechSynthesisUtterance) return followText();
  const speech = new SpeechSynthesisUtterance(samples[sampleLevel][0]);
  speech.voice = englishVoice;
  speech.lang = englishVoice.lang;
  speech.rate = 0.9;
  speech.onend = () => { if (utterance === speech) finishListening(); };
  speech.onerror = () => { if (utterance === speech) followText(); };
  utterance = speech;
  speechTimer = setTimeout(stopListening, 15000);
  voice.speak(speech);
};
window.addEventListener("pagehide", stopListening);
document.addEventListener("visibilitychange", () => { if (document.hidden) stopListening(); });

const reveals = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add("entered");
    reveals.unobserve(entry.target);
  }
});
document.querySelectorAll(".steps-grid, .film-reel, .turntable").forEach(el => reveals.observe(el));

const params = new URLSearchParams(window.location.search);
if (params.has("register") || params.has("login")) {
  openAuthModal(params.has("register") ? "register" : "login", params.has("trial") ? "/ogren?trial" : "/ogren");
  history.replaceState(null, "", "/");
}
