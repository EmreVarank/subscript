// Çerez ve kimlik kullanmadan, her sekmede her adımı bir kez sayar.
function subscriptSource() {
  let source = "";
  try { source = sessionStorage.getItem("subscript_source") || ""; } catch {}
  if (source) return source;
  source = new URLSearchParams(location.search).get("utm_source") || "";
  if (!source && document.referrer) {
    const host = new URL(document.referrer).hostname.replace(/^www\./, "");
    if (host !== location.hostname.replace(/^www\./, "")) source = host;
  }
  source = source.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40) || "direct";
  try { sessionStorage.setItem("subscript_source", source); } catch {}
  return source;
}

function subscriptTrack(step) {
  const key = "subscript_step_" + step;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch { return; }
  fetch("/api/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ step, source: subscriptSource() }),
    keepalive: true
  }).catch(() => {});
}

subscriptSource();
