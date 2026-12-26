import test from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const adminEmail = "yonetici@example.invalid";
const ownerTestEmail = "deneme-hesabim@example.invalid";
const password = "gecici-sifre-123";
const dir = mkdtempSync(join(tmpdir(), "subscript-growth-test-"));
const dbFile = join(dir, "test.sqlite");
let base, server, google, googlePayload;
let ipCounter = 1;

test.before(async () => {
  google = createHttpServer((_, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(googlePayload));
  });
  await new Promise((done) => google.listen(0, "127.0.0.1", done));
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["src/server.js"], { env: {
    ...process.env, NODE_ENV: "test", PORT: String(port), APP_URL: base, DATABASE_FILE: dbFile,
    MEDIA_REQUESTS_FILE: join(dir, "requests.json"), ADMIN_EMAIL: adminEmail, STATS_EXCLUDE_EMAILS: ` ${ownerTestEmail.toUpperCase()} `,
    TRUST_PROXY: "1", SMTP_HOST: "", GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_TOKENINFO_URL: `http://127.0.0.1:${google.address().port}/`
  }, stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((done, reject) => {
    const timeout = setTimeout(() => reject(new Error("Sunucu başlamadı")), 20000);
    server.stdout.on("data", (chunk) => { if (chunk.toString().includes("subscript API:")) { clearTimeout(timeout); done(); } });
    server.once("exit", () => { clearTimeout(timeout); reject(new Error("Sunucu kapandı")); });
  });
});

test.after(async () => {
  server.kill();
  await new Promise((done) => server.once("exit", done));
  await new Promise((done) => google.close(done));
  rmSync(dir, { recursive: true, force: true });
});

// Hız sınırları testleri birbirine bağlamasın diye her istek ayrı IP kullanır.
async function post(path, body, headers = {}) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, "User-Agent": "Mozilla/5.0", "X-Real-IP": `198.51.100.${ipCounter++ % 250 + 1}`, ...headers },
    body: JSON.stringify(body)
  });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get("set-cookie")?.split(";")[0] };
}

async function createAccount(name, email, source) {
  const registered = await post("/api/auth/register", { name, email, password, source });
  assert.equal(registered.status, 201);
  const verified = await post("/api/auth/verify-code", { name: email, password, code: registered.data.testCode });
  assert.equal(verified.status, 200);
  return verified.cookie;
}

test("Yarım kalan kayıt aynı e-postayla sürdürülebilir", async () => {
  const email = "yarim@example.invalid";
  const first = await post("/api/auth/register", { name: "Yarim", email, password: "ilk-sifre-123" });
  assert.equal(first.status, 201);
  const second = await post("/api/auth/register", { name: "Yarim Yeni", email, password });
  assert.equal(second.status, 201);
  if (first.data.testCode !== second.data.testCode) {
    assert.equal((await post("/api/auth/verify-code", { name: email, password, code: first.data.testCode })).status, 400);
  }
  // Kodu isteyen başkasının şifresi, e-posta sahibinin hesabına yerleşmemeli.
  assert.equal((await post("/api/auth/verify-code", { name: email, password: "ilk-sifre-123", code: second.data.testCode })).status, 400);
  assert.equal((await post("/api/auth/verify-code", { name: email, password, code: second.data.testCode })).status, 200);
  assert.equal((await post("/api/auth/login", { name: "Yarim Yeni", password })).status, 200);
  assert.equal((await post("/api/auth/register", { name: "Baska", email, password })).status, 409);
});

test("Yarım kayıt başkasının kullanıcı adını alamaz ve kod isteği sınırlıdır", async () => {
  await createAccount("Dolu Ad", "dolu@example.invalid");
  const email = "sinir@example.invalid";
  assert.equal((await post("/api/auth/register", { name: "Sinir", email, password })).status, 201);
  assert.equal((await post("/api/auth/register", { name: "Dolu Ad", email, password })).status, 409);
  for (let i = 0; i < 3; i++) assert.equal((await post("/api/auth/register", { name: "Sinir", email, password })).status, 201);
  assert.equal((await post("/api/auth/register", { name: "Sinir", email, password })).status, 429);
});

test("E-posta adresiyle giriş yapılabilir", async () => {
  await createAccount("Epostali", "epostali@example.invalid");
  assert.equal((await post("/api/auth/login", { name: "EPOSTALI@example.invalid", password })).status, 200);
  assert.equal((await post("/api/auth/login", { name: "epostali@example.invalid", password: "yanlis-sifre" })).status, 401);
});

test("Doğrulanmamış hesap Google ile açılır ve eski şifre geçersiz olur", async () => {
  const email = "bekleyen@example.invalid";
  await post("/api/auth/register", { name: "Bekleyen", email, password });
  googlePayload = { aud: "test-client", iss: "https://accounts.google.com", email_verified: "true", email, name: "Bekleyen" };
  const signedIn = await post("/api/auth/google", { credential: "test" });
  assert.equal(signedIn.status, 200);
  assert.equal((await fetch(base + "/api/me", { headers: { Cookie: signedIn.cookie } })).status, 200);
  assert.equal((await post("/api/auth/login", { name: email, password })).status, 401);
});

test("Adım sayımı botları, bilinmeyen adımları ve sahibin hesaplarını dışarıda bırakır", async () => {
  const event = { step: "landing", source: "Instagram" };
  assert.equal((await post("/api/event", event)).status, 204);
  assert.equal((await post("/api/event", event, { "User-Agent": "Googlebot/2.1" })).status, 204);
  assert.equal((await post("/api/event", { step: "bilinmeyen" })).status, 400);
  assert.equal((await post("/api/event", event, { Origin: "https://baska.example" })).status, 403);
  const adminCookie = await createAccount("Yonetici", adminEmail, "instagram");
  await createAccount("Deneme Hesabim", ownerTestEmail, "instagram");
  const userCookie = await createAccount("Gercek", "gercek@example.invalid", "instagram");
  for (let groupIndex = 0; groupIndex < 3; groupIndex++) {
    assert.equal((await post("/api/progress", { clipId: "the-office", groupIndex, completed: true, attempts: 1 }, { Cookie: userCookie })).status, 200);
  }
  const funnel = async () => (await (await fetch(base + "/api/admin/overview", { headers: { Cookie: adminCookie } })).json()).funnel;
  let instagram = (await funnel()).sources.find((row) => row.source === "instagram");
  assert.deepEqual(instagram, { source: "instagram", landing: 1, trial_open: 0, trial_part: 0, trial_done: 0, registered: 1, verified: 1, practiced: 1, returned: 0 });

  const db = new DatabaseSync(dbFile);
  db.exec("PRAGMA busy_timeout = 5000");
  db.prepare("UPDATE users SET created_at = ? WHERE email = 'gercek@example.invalid'").run(new Date(Date.now() - 2 * 86400_000).toISOString());
  db.close();
  const after = await funnel();
  instagram = after.sources.find((row) => row.source === "instagram");
  assert.equal(instagram.returned, 1);
  assert.equal(after.totals.landing, 1);
});

test("Kaynak adı zararsız kısa metne indirgenir", async () => {
  assert.equal((await post("/api/event", { step: "landing", source: "<img src=x>".repeat(20) })).status, 204);
  const db = new DatabaseSync(dbFile);
  db.exec("PRAGMA busy_timeout = 5000");
  for (const { source } of db.prepare("SELECT source FROM funnel_counts").all()) assert.match(source, /^[a-z0-9._-]{1,40}$/);
  db.close();
});

test("Arama motoru dosyaları, paylaşım etiketleri ve sağlık kontrolü", async () => {
  const robots = await fetch(base + "/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get("content-type"), /^text\/plain/);
  assert.match(await robots.text(), /Sitemap: https:\/\/subscript\.com\.tr\/sitemap\.xml/);
  const sitemap = await fetch(base + "/sitemap.xml");
  assert.match(sitemap.headers.get("content-type"), /^application\/xml/);
  const landing = await (await fetch(base + "/")).text();
  assert.match(landing, /property="og:image" content="https:\/\/subscript\.com\.tr\/og\.png"/);
  assert.equal((await fetch(base + "/og.png")).status, 200);
  const health = await fetch(base + "/healthz", { method: "HEAD", redirect: "manual" });
  assert.equal(health.status, 200);
});

test("Metin dosyaları sıkıştırılır ve sürümlü dosyalar önbelleğe alınır", async () => {
  const css = await fetch(base + "/style.css?v=1", { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(css.headers.get("content-encoding"), "gzip");
  assert.match(css.headers.get("cache-control"), /max-age=\d+/);
  assert.match(await css.text(), /\{/);
  const page = await fetch(base + "/", { headers: { "Accept-Encoding": "identity" } });
  assert.equal(page.headers.get("content-encoding"), null);
  assert.equal(page.headers.get("cache-control"), "no-cache");
});
