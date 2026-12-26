// ─── Config & .env Yükleyici ──────────────────────────────────────────────────
import { createServer } from "node:http";
import { isIP } from "node:net";
import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { extname, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect as tlsConnect } from "node:tls";
import { connect as netConnect } from "node:net";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// .env dosyasını oku ve process.env'e yükle (sadece set olmayan key'ler için)
(function loadEnv() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const envPath = join(root, ".env");
  if (!existsSync(envPath)) return;
  try {
    const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
      if (key && !(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch (e) {
    console.warn("[config] .env okunamadı:", e.message);
  }
})();

// PostgreSQL hazırlık notu: DATABASE_URL varsa pg paketi gerekir.
// import pg from 'pg'; // const { Pool } = pg;
// Şimdilik DATABASE_URL varsa uyarı ver, SQLite kullan.
if (process.env.DATABASE_URL) {
  console.warn(
    "[config] DATABASE_URL algılandı ancak pg paketi kurulmadığı için SQLite kullanılıyor.\n" +
    "         PostgreSQL entegrasyonu için: npm install pg"
  );
}

const root = fileURLToPath(new URL("..", import.meta.url));
const publicDir = join(root, "public");
const contentDir = join(root, "content");
const port = Number(process.env.PORT || 8080);
const adminEmail = (process.env.ADMIN_EMAIL || (process.env.NODE_ENV === "production" ? "" : "admin@hotmail.com")).toLowerCase();
const isAdmin = (user) => Boolean(adminEmail && user && String(user.email || "").toLowerCase() === adminEmail && (process.env.NODE_ENV !== "production" || user.email_verified));
// Sahibin deneme hesapları dönüşüm sayımını bozmasın.
const statsExcludedEmails = new Set([adminEmail, ...(process.env.STATS_EXCLUDE_EMAILS || "").toLowerCase().split(",").map((email) => email.trim())].filter(Boolean));
const funnelSteps = ["landing", "trial_open", "trial_part", "trial_done"];
const googleTokenInfoUrl = (process.env.NODE_ENV === "test" && process.env.GOOGLE_TOKENINFO_URL) || "https://oauth2.googleapis.com/tokeninfo";
const allowedLevels = new Set(["A1", "A2", "B1", "B2", "C1"]);
const allowedLearningGoals = new Set(["listening", "speaking", "work", "travel"]);
const allowedDailyMinutes = new Set([5, 10, 15, 20, 30]);
const allowedCheckoutPlans = new Set(["pro_monthly", "pro_yearly"]);
const paymentProvider = ["stripe", "iyzico"].includes(process.env.PAYMENT_PROVIDER) ? process.env.PAYMENT_PROVIDER : "iyzico";
const paymentsEnabled = process.env.PAYMENTS_ENABLED === "true";
const stripeTrialDays = Math.max(0, Math.min(30, Number(process.env.STRIPE_TRIAL_DAYS || 7)) || 0);
const planEntitlements = {
  free: { dailyDistinctClips: 2, savedItems: 25, reviewItems: 20 },
  pro: { dailyDistinctClips: Infinity, savedItems: Infinity, reviewItems: Infinity }
};
const entitlementFor = (user) => planEntitlements[!paymentsEnabled || user?.plan === "pro" ? "pro" : "free"];
const appUrl = process.env.APP_URL || `http://localhost:${port}`;
const dataDir = join(root, "data");
const mediaRequestsFile = process.env.MEDIA_REQUESTS_FILE ? resolve(process.env.MEDIA_REQUESTS_FILE) : join(dataDir, "media_requests.json");
const usersFile = join(dataDir, "users.json");
const databaseFile = process.env.DATABASE_FILE
  ? resolve(root, process.env.DATABASE_FILE)
  : join(dataDir, "subscript.sqlite");

// ─── Veritabanı Kurulumu ──────────────────────────────────────────────────────
mkdirSync(dataDir, { recursive: true });
const database = new DatabaseSync(databaseFile);

database.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    level TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS email_verifications (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_codes (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS account_action_codes (
    session_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_progress (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    clip_id TEXT NOT NULL,
    group_index INTEGER NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    first_try INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, clip_id, group_index)
  );

  CREATE TABLE IF NOT EXISTS user_clip_progress_resets (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    clip_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (user_id, clip_id)
  );

  CREATE TABLE IF NOT EXISTS visitor_entries (
    id INTEGER PRIMARY KEY,
    ip TEXT NOT NULL,
    visited_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS visitor_entries_time ON visitor_entries(visited_at);
  CREATE TABLE IF NOT EXISTS traffic_entries (
    id INTEGER PRIMARY KEY,
    ip TEXT NOT NULL,
    visited_at TEXT NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    status INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    user_agent TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS traffic_entries_time ON traffic_entries(visited_at);
  CREATE INDEX IF NOT EXISTS traffic_entries_ip_time ON traffic_entries(ip, visited_at);

  CREATE TABLE IF NOT EXISTS visitor_daily_counts (
    day TEXT PRIMARY KEY,
    visits INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS funnel_counts (
    day TEXT NOT NULL,
    step TEXT NOT NULL,
    source TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, step, source)
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 0,
    window_start TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dictionary_cache (
    word TEXT PRIMARY KEY,
    meaning TEXT NOT NULL,
    source TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS daily_clip_usage (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    usage_date TEXT NOT NULL,
    clip_id TEXT NOT NULL,
    PRIMARY KEY (user_id, usage_date, clip_id)
  );

  CREATE TABLE IF NOT EXISTS user_review_items (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    clip_id TEXT NOT NULL,
    group_index INTEGER NOT NULL,
    word TEXT NOT NULL,
    wrong_count INTEGER NOT NULL DEFAULT 1,
    last_wrong_at TEXT NOT NULL,
    review_interval_days INTEGER NOT NULL DEFAULT 1,
    next_review_at TEXT,
    PRIMARY KEY (user_id, clip_id, group_index, word)
  );
  CREATE INDEX IF NOT EXISTS user_review_items_user_idx
    ON user_review_items (user_id, last_wrong_at DESC);

  CREATE TABLE IF NOT EXISTS user_saved_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK(item_type IN ('word', 'sentence', 'clip')),
    clip_id TEXT NOT NULL,
    group_index INTEGER NOT NULL DEFAULT -1,
    content TEXT NOT NULL,
    example_text TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, item_type, clip_id, group_index, content)
  );
  CREATE INDEX IF NOT EXISTS user_saved_items_user_idx
    ON user_saved_items (user_id, updated_at DESC);

  CREATE TABLE IF NOT EXISTS user_subscriptions (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    plan TEXT NOT NULL CHECK(plan IN ('pro_monthly', 'pro_yearly')),
    status TEXT NOT NULL,
    trial_ends_at TEXT,
    current_period_end TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS user_subscriptions_stripe_subscription_idx
    ON user_subscriptions (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS stripe_webhook_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    received_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_billing_profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    identity_number TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    zip_code TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'Türkiye',
    updated_at TEXT NOT NULL
  );
`);

// users tablosuna email_verified, verified_at, plan, daily_clips_used sütunlarını ekle (zaten varsa yoksay)
try { database.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN verified_at TEXT"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN daily_clips_used INTEGER NOT NULL DEFAULT 0"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN last_active_date TEXT"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN avatar_color TEXT NOT NULL DEFAULT 'violet'"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN avatar_style TEXT NOT NULL DEFAULT 'lorelei'"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN avatar_seed TEXT"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN display_name TEXT"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN learning_goal TEXT"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN daily_minutes INTEGER NOT NULL DEFAULT 10"); } catch {}
try { database.exec("ALTER TABLE users ADD COLUMN signup_source TEXT"); } catch {}
try { database.exec("ALTER TABLE user_review_items ADD COLUMN review_interval_days INTEGER NOT NULL DEFAULT 1"); } catch {}
try { database.exec("ALTER TABLE user_review_items ADD COLUMN next_review_at TEXT"); } catch {}
database.exec("UPDATE user_review_items SET next_review_at = last_wrong_at WHERE next_review_at IS NULL");

// ─── Yardımcı Fonksiyonlar ────────────────────────────────────────────────────
const json       = (file) => JSON.parse(readFileSync(file, "utf8"));
function writeAtomic(file, content) {
  const temporaryFile = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(temporaryFile, content, "utf8");
    renameSync(temporaryFile, file);
  } finally {
    if (existsSync(temporaryFile)) unlinkSync(temporaryFile);
  }
}
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");
const send       = (res, status, body, extraHeaders = {}) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...extraHeaders
  });
  res.end(status === 204 ? undefined : JSON.stringify(body));
};
class InvalidJsonError extends Error {}
class RequestTooLargeError extends Error {}
const authCookieHeader = (token, maxAgeSeconds = 30 * 24 * 60 * 60) => ({
  "Set-Cookie": `subscript_token=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`
});
const clearAuthCookieHeader = () => ({
  "Set-Cookie": `subscript_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`
});
const readBody   = async (req, maxBytes = 1_000_000) => {
  const declaredSize = Number(req.headers["content-length"] || 0);
  if (declaredSize > maxBytes) throw new RequestTooLargeError("Request body too large");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new RequestTooLargeError("Request body too large");
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks).toString("utf8");
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new InvalidJsonError("Invalid JSON request body");
  }
};
const readRawBody = async (req, maxBytes = 1_000_000) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new RequestTooLargeError("Request body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};
const publicUser = ({ password_hash, passwordHash, ...user }) => ({
  ...user,
  createdAt: user.created_at || user.createdAt,
  emailVerified: Boolean(user.email_verified),
  isAdmin: isAdmin(user),
  avatarColor: user.avatar_color || user.avatarColor || "violet",
  avatarStyle: user.avatar_style || user.avatarStyle || "lorelei",
  avatarSeed: user.avatar_seed || user.avatarSeed || user.name,
  displayName: user.display_name || user.displayName || user.name,
  plan: user.plan || "free",
  dailyClipsUsed: user.daily_clips_used || 0,
  learningGoal: user.learning_goal || user.learningGoal || null,
  dailyMinutes: Number(user.daily_minutes || user.dailyMinutes || 10)
});
const hashPassword  = (password, salt = randomBytes(16).toString("hex")) =>
  `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
const validPassword = (password, stored) => {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual         = scryptSync(password, salt, 64).toString("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const actualBuffer   = Buffer.from(actual,   "hex");
  return expectedBuffer.length === actualBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer);
};
const makeToken    = ()        => randomBytes(32).toString("hex");
const tokenHash    = (value)   => createHash("sha256").update(value).digest("hex");
const now          = ()        => new Date().toISOString();
const applicationDate = (value = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.APP_TIME_ZONE || "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};
const sessionExpiry = ()       => new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
const hourExpiry   = ()        => new Date(Date.now() + 3_600_000).toISOString();

function validStripeSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(signatureHeader.split(",").map((part) => part.split("=", 2)));
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isFinite(timestamp) || !signature || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody.toString("utf8")}`).digest("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const actualBuffer = Buffer.from(signature, "hex");
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

async function iyzicoRequest(path, payload) {
  const apiKey = process.env.IYZICO_API_KEY || "";
  const secretKey = process.env.IYZICO_SECRET_KEY || "";
  const baseUrl = process.env.IYZICO_API_URL || "https://sandbox-api.iyzipay.com";
  if (!apiKey || !secretKey) throw new Error("iyzico API anahtarları yapılandırılmamış.");
  const body = JSON.stringify(payload);
  const randomKey = randomBytes(16).toString("hex");
  const signature = createHmac("sha256", secretKey).update(`${randomKey}${path}${body}`).digest("hex");
  const authorization = Buffer.from(`apiKey:${apiKey}&randomKey:${randomKey}&signature:${signature}`).toString("base64");
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `IYZWSv2 ${authorization}`, "x-iyzi-rnd": randomKey },
    body
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.status === "failure") throw new Error(result.errorMessage || "iyzico ödeme formu oluşturulamadı.");
  return result;
}

// ─── Rate Limiter & Arka Plan İş Kuyruğu ───────────────────────────────────────
const rateLimitMap = new Map(); // key -> { count, windowStart }
const activeJobs   = new Map(); // jobId -> { id, status, logs, title, url, level }

function checkRateLimit(key, maxRequests = 10, windowMs = 60_000) {
  const nowMs = Date.now();
  const entry = rateLimitMap.get(key) || { count: 0, windowStart: nowMs };

  if (nowMs - entry.windowStart > windowMs) {
    rateLimitMap.set(key, { count: 1, windowStart: nowMs });
    return true;
  }

  if (entry.count >= maxRequests) return false;

  entry.count++;
  rateLimitMap.set(key, entry);
  return true;
}

function getClientIp(req) {
  if (process.env.TRUST_PROXY === "1" && req.headers["x-real-ip"]) {
    return String(req.headers["x-real-ip"]).trim();
  }
  return req.socket.remoteAddress || "unknown";
}

function hasValidRequestOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

// ─── E-posta Gönderimi (Yerleşik RFC SMTP & Dev Fallback) ──────────────────
async function sendEmail({ to, subject, html }) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || "";
  const pass = process.env.SMTP_PASS || "";
  const from = process.env.SMTP_FROM || user || "noreply@subscript.local";

  if (!host && process.env.NODE_ENV === "production") {
    throw new Error("SMTP yapılandırılmamış.");
  }

  if (!host) {
    console.log(`\n${"─".repeat(60)}`);
    console.log(`[DEV E-POSTA] Kime:    ${to}`);
    console.log(`[DEV E-POSTA] Konu:    ${subject}`);
    console.log(`[DEV E-POSTA] İçerik:\n${html}`);
    console.log(`${"─".repeat(60)}\n`);
    return { dev: true };
  }

  return new Promise((resolve) => {
    const isSecure = port === 465;
    const socket = isSecure
      ? tlsConnect({ host, port, servername: host })
      : netConnect({ host, port });

    let step = 0;
    let buffer = "";

    const write = (cmd) => socket.write(cmd + "\r\n");

    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\r\n");
      buffer = lines.pop();

      for (const line of lines) {
        const code = line.slice(0, 3);
        if (line.charAt(3) === "-") continue;

        if (code === "220" && step === 0) {
          step++;
          write(`EHLO ${host}`);
        } else if (code === "250" && step === 1) {
          if (user && pass) {
            step++;
            write("AUTH LOGIN");
          } else {
            step = 5;
            write(`MAIL FROM:<${from}>`);
          }
        } else if (code === "334" && step === 2) {
          step++;
          write(Buffer.from(user).toString("base64"));
        } else if (code === "334" && step === 3) {
          step++;
          write(Buffer.from(pass).toString("base64"));
        } else if (code === "235" && step === 4) {
          step++;
          write(`MAIL FROM:<${from}>`);
        } else if (code === "250" && step === 5) {
          step++;
          write(`RCPT TO:<${to}>`);
        } else if (code === "250" && step === 6) {
          step++;
          write("DATA");
        } else if (code === "354" && step === 7) {
          step++;
          const emailData = [
            `From: ${from}`,
            `To: ${to}`,
            `Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`,
            "MIME-Version: 1.0",
            "Content-Type: text/html; charset=UTF-8",
            "",
            html,
            "."
          ].join("\r\n");
          write(emailData);
        } else if (code === "250" && step === 8) {
          step++;
          write("QUIT");
          socket.end();
          console.log(`[SMTP] E-posta başarıyla iletildi ➔ ${to}`);
          resolve({ dev: false, success: true });
        } else if (parseInt(code) >= 400) {
          socket.destroy();
          console.error(`[SMTP HATASI] ${line}`);
          resolve({ dev: false, error: line });
        }
      }
    });

    socket.on("error", (err) => {
      console.error("[SMTP BAĞLANTI HATASI]", err.message);
      resolve({ dev: false, error: err.message });
    });

    setTimeout(() => {
      socket.destroy();
      resolve({ dev: false, timeout: true });
    }, 10000);
  });
}

async function sendVerificationCode(user) {
  const code = String(randomInt(0, 1000000)).padStart(6, "0");
  const result = await sendEmail({
    to: user.email,
    subject: "subscript. — Doğrulama kodun",
    html: `<p>Merhaba ${escapeHtml(user.name)},</p><p>Doğrulama kodun: <strong>${code}</strong></p><p>Kod 10 dakika geçerlidir.</p>`
  });
  if (result.error || result.timeout) return null;
  database.prepare(`INSERT OR REPLACE INTO email_codes (user_id, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)`)
    .run(user.id, tokenHash(`${user.id}:${code}`), new Date(Date.now() + 10 * 60_000).toISOString());
  return code;
}

// ─── Veri Göçü (users.json → SQLite) ─────────────────────────────────────────
function migrateUsers() {
  const count = database.prepare("SELECT COUNT(*) AS count FROM users").get().count;
  if (count > 0 || !existsSync(usersFile)) return;
  const users = json(usersFile);
  const insert = database.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, level, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const user of users) {
    insert.run(user.id, user.name, user.email, user.passwordHash, user.level || null, user.createdAt || now());
  }
}
migrateUsers();

function cleanExpiredAuthRecords() {
  const timestamp = now();
  database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(timestamp);
  database.prepare("DELETE FROM password_resets WHERE expires_at <= ? OR used = 1").run(timestamp);
  database.prepare("DELETE FROM email_verifications WHERE expires_at <= ?").run(timestamp);
  database.prepare("DELETE FROM account_action_codes WHERE expires_at <= ?").run(timestamp);
  database.prepare("DELETE FROM visitor_entries WHERE visited_at <= ?").run(new Date(Date.now() - 30 * 86400_000).toISOString());
  database.prepare("DELETE FROM traffic_entries WHERE visited_at <= ?").run(new Date(Date.now() - 30 * 86400_000).toISOString());
}
cleanExpiredAuthRecords();
setInterval(cleanExpiredAuthRecords, 6 * 60 * 60 * 1000).unref();

// ─── Auth Yardımcıları ────────────────────────────────────────────────────────
function extractToken(req) {
  const value  = req.headers.authorization || "";
  const bearer = value.replace(/^Bearer\s+/i, "").trim();
  if (bearer) return bearer;
  if (req.headers.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)subscript_token=([^;]+)/);
    if (match) return decodeURIComponent(match[1].trim());
  }
  return null;
}

function verifyAccountAction(req, user, action, body) {
  if (body.password) {
    const fullUser = database.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id);
    return Boolean(fullUser && validPassword(String(body.password), fullUser.password_hash));
  }
  const code = String(body.code || "").trim();
  const sessionHash = tokenHash(extractToken(req));
  if (!/^\d{6}$/.test(code)) return false;
  const updated = database.prepare("UPDATE account_action_codes SET attempts = attempts + 1 WHERE session_hash = ? AND user_id = ? AND action = ? AND expires_at > ? AND attempts < 5")
    .run(sessionHash, user.id, action, now());
  if (!updated.changes) return false;
  const record = database.prepare("SELECT code_hash FROM account_action_codes WHERE session_hash = ?").get(sessionHash);
  if (record.code_hash !== tokenHash(`${sessionHash}:${user.id}:${user.email}:${action}:${code}`)) return false;
  database.prepare("DELETE FROM account_action_codes WHERE session_hash = ?").run(sessionHash);
  return true;
}

function currentUser(req) {
  const token = extractToken(req);
  if (!token) return null;
  const session = database.prepare(`
    SELECT users.id, users.name, users.email, users.level, users.created_at,
           users.email_verified, users.verified_at, users.plan, users.daily_clips_used, users.last_active_date,
           users.avatar_color, users.avatar_style, users.avatar_seed, users.display_name,
           users.learning_goal, users.daily_minutes
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.email_verified = 1
  `).get(tokenHash(token), now());
  return session || null;
}

function createSession(userId) {
  const sessionToken = makeToken();
  database.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash(sessionToken), userId, sessionExpiry(), now());
  return sessionToken;
}

function findUserByEmail(email) {
  return database.prepare(`
    SELECT id, name, email, password_hash, level, created_at, email_verified, verified_at
    FROM users
    WHERE email = ?
  `).get(email);
}
function findUserByName(name) {
  return database.prepare(`
    SELECT id, name, email, password_hash, level, created_at, email_verified, verified_at
    FROM users
    WHERE LOWER(name) = LOWER(?)
    LIMIT 1
  `).get(name);
}

function findUserByLogin(value) {
  const login = String(value || "").trim();
  return (login.includes("@") && findUserByEmail(login.toLowerCase())) || findUserByName(login);
}

// ─── Dönüşüm Sayımı ───────────────────────────────────────────────────────────
function normalizeSource(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40) || "direct";
}

function recordFunnelStep(step, rawSource) {
  const day = applicationDate();
  let source = normalizeSource(rawSource);
  const known = database.prepare("SELECT 1 FROM funnel_counts WHERE day = ? AND source = ? LIMIT 1").get(day, source);
  if (!known && database.prepare("SELECT COUNT(DISTINCT source) AS count FROM funnel_counts WHERE day = ?").get(day).count >= 50) source = "other";
  database.prepare("INSERT INTO funnel_counts (day, step, source, count) VALUES (?, ?, ?, 1) ON CONFLICT(day, step, source) DO UPDATE SET count = count + 1")
    .run(day, step, source);
}

function funnelReport() {
  const empty = () => ({ landing: 0, trial_open: 0, trial_part: 0, trial_done: 0, registered: 0, verified: 0, practiced: 0, returned: 0 });
  const totals = empty();
  const sources = new Map();
  const add = (source, step, count) => {
    if (!sources.has(source)) sources.set(source, { source, ...empty() });
    sources.get(source)[step] += count;
    totals[step] += count;
  };
  for (const row of database.prepare(`
    SELECT step, source, SUM(count) AS count FROM funnel_counts
    WHERE day > date('now', '+3 hours', '-30 days') GROUP BY step, source
  `).all()) add(row.source, row.step, row.count);
  // Deneme iki parçayı hesaba taşır; üçüncü parça kayıttan sonraki ilk gerçek çalışmadır.
  for (const user of database.prepare(`
    SELECT email, COALESCE(signup_source, 'unknown') AS source, email_verified,
      (SELECT COUNT(*) FROM user_progress WHERE user_id = users.id AND completed = 1) >= 3 AS practiced,
      EXISTS (SELECT 1 FROM user_progress WHERE user_id = users.id
        AND date(updated_at, '+3 hours') > date(users.created_at, '+3 hours')) AS returned
    FROM users WHERE date(created_at, '+3 hours') > date('now', '+3 hours', '-30 days')
  `).all()) {
    if (statsExcludedEmails.has(user.email.toLowerCase())) continue;
    add(user.source, "registered", 1);
    if (user.email_verified) add(user.source, "verified", 1);
    if (user.practiced) add(user.source, "practiced", 1);
    if (user.returned) add(user.source, "returned", 1);
  }
  return { totals, sources: [...sources.values()].sort((a, b) => b.registered - a.registered || b.landing - a.landing) };
}

function trialClip(clips) {
  return clips.find(c => c.id === "the-office" && c.groupCount > 2)
    || clips.find(c => c.groupCount > 2);
}

function catalog() {
  return json(join(contentDir, "clips.json"));
}
function validateClipMetadata(body) {
  const id = String(body.id || "").trim();
  const title = String(body.title || "").trim();
  const level = String(body.level || "").toUpperCase();
  const youtubeId = String(body.youtubeId || "").trim();
  const dataFile = String(body.dataFile || "").trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 80) return "Geçersiz klip kimliği.";
  if (!title || title.length > 120) return "Klip başlığı 1-120 karakter arasında olmalı.";
  if (!allowedLevels.has(level)) return "Geçersiz seviye.";
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) return "Geçersiz YouTube video kimliği.";
  const file = resolve(contentDir, dataFile);
  if (relative(contentDir, file).startsWith("..") || !dataFile.endsWith(".json")) return "Geçersiz klip veri dosyası.";
  if (!existsSync(file)) return "Klip veri dosyası bulunamadı.";
  try {
    const data = json(file);
    if (!Array.isArray(data.groups)) return "Klip veri dosyası geçersiz.";
  } catch {
    return "Klip veri dosyası okunamadı.";
  }
  return null;
}

function validateGroups(groups) {
  if (!Array.isArray(groups) || groups.length === 0 || groups.length > 120) {
    return "Klip 1-120 parça içermelidir.";
  }
  for (const group of groups) {
    if (!group || !Number.isFinite(group.start) || !Number.isFinite(group.end)
      || group.start < 0 || group.end < group.start || group.end > 86_400
      || !Array.isArray(group.sentences) || group.sentences.length === 0 || group.sentences.length > 20) {
      return "Geçersiz klip parça yapısı.";
    }
    for (const sentence of group.sentences) {
      const text = String(sentence?.text || "").trim();
      if (!sentence || !Number.isFinite(sentence.start) || !Number.isFinite(sentence.end)
        || sentence.start < group.start || sentence.end < sentence.start || sentence.end > group.end
        || !text || text.length > 500 || !Array.isArray(sentence.blankIndexes)
        || sentence.blankIndexes.some((index) => !Number.isInteger(index) || index < 0)) {
        return "Geçersiz cümle yapısı.";
      }
    }
  }
  return null;
}

// ─── Sözlük Motoru ────────────────────────────────────────────────────────────
const BASE_DICTIONARY = {
  happens: "olmak, meydana gelmek",
  settle: "uzlaşmak, halletmek",
  irish: "İrlandalılar",
  bodies: "cesetler, bedenler",
  would: "istemek (-ecekti)",
  smart: "akıllı, zeki",
  amount: "miktar, tutar",
  relationship: "ilişki, bağ",
  history: "geçmiş, tarih",
  another: "bir diğeri, başka",
  privy: "haberdar, gizli ortak",
  unanimous: "oy birliğiyle",
  guess: "tahmin etmek",
  leads: "yol açmak, götürmek",
  three: "üç",
  always: "her zaman, daima",
  never: "asla, hiçbir zaman",
  sometimes: "bazen, ara sıra",
  because: "çünkü, zira",
  before: "önce, önceden",
  after: "sonra, ardından",
  believe: "inanmak, güvenmek",
  understand: "anlamak, kavramak",
  remember: "hatırlamak, anımsamak",
  forget: "unutmak",
  family: "aile",
  friend: "arkadaş, dost",
  business: "iş, ticaret, mesele",
  problem: "sorun, problem",
  reason: "sebep, neden, gerekçe",
  question: "soru, sorgulamak",
  answer: "cevap, yanıt vermek",
  decision: "karar",
  danger: "tehlike",
  secret: "sır, gizli",
  future: "gelecek",
  truth: "gerçek, hakikat",
  promise: "söz, söz vermek",
  people: "insanlar, halk",
  money: "para",
  power: "güç, iktidar",
  respect: "saygı, saygı duymak"
};

async function lookupWord(rawWord) {
  const word = String(rawWord || "").toLowerCase().replace(/[^a-z']/g, "").trim();
  if (!word) return null;

  // 1. Veritabanı önbelleği
  const cached = database.prepare("SELECT meaning FROM dictionary_cache WHERE word = ?").get(word);
  if (cached) return { word, meaning: cached.meaning, source: "cache" };

  // 2. Dahili temel sözlük
  if (BASE_DICTIONARY[word]) {
    const meaning = BASE_DICTIONARY[word];
    try {
      database.prepare("INSERT OR REPLACE INTO dictionary_cache (word, meaning, source, created_at) VALUES (?, ?, ?, ?)")
        .run(word, meaning, "builtin", now());
    } catch {}
    return { word, meaning, source: "builtin" };
  }

  // 3. Çevrimiçi çeviri API'si (MyMemory Fallback)
  try {
    const res = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|tr`,
      { signal: AbortSignal.timeout(2000) }
    );
    if (res.ok) {
      const data = await res.json();
      const match = data?.responseData?.translatedText;
      if (match && match.toLowerCase() !== word) {
        try {
          database.prepare("INSERT OR REPLACE INTO dictionary_cache (word, meaning, source, created_at) VALUES (?, ?, ?, ?)")
            .run(word, match, "mymemory", now());
        } catch {}
        return { word, meaning: match, source: "mymemory" };
      }
    }
  } catch {}

  return { word, meaning: "bağlamdan çıkarınız", source: "fallback" };
}

function clipProgressRevision(userId, clipId) {
  return database.prepare("SELECT revision FROM user_clip_progress_resets WHERE user_id = ? AND clip_id = ?")
    .get(userId, clipId)?.revision ?? 0;
}

// ─── API Router ───────────────────────────────────────────────────────────────
async function api(req, res, url) {
  const ip = getClientIp(req);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  // Cookie tabanlı oturumlarda dış sitelerden gelen durum değiştiren istekleri reddet.
  // Bearer kullanan API istemcileri ve Stripe webhook'u bu kurala tabi değildir.
  const unsafeMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  const hasSessionCookie = /(?:^|;\s*)subscript_token=/.test(req.headers.cookie || "");
  if (unsafeMethod && hasSessionCookie && path !== "/api/subscription/webhook" && !hasValidRequestOrigin(req)) {
    return send(res, 403, { error: "Geçersiz istek kaynağı." });
  }

  // ── GET /api/clips ─────────────────────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/clips") {
    const user = currentUser(req);
    const clips = catalog();
    return send(res, 200, {
      clips,
      trialClipId: trialClip(clips)?.id ?? null,
      user: user ? publicUser(user) : null
    });
  }

  // ── GET /api/clips/:id ─────────────────────────────────────────────────────
  if (req.method === "GET" && url.pathname.startsWith("/api/clips/")) {
    const id   = decodeURIComponent(url.pathname.slice("/api/clips/".length));
    const clips = catalog();
    const item = clips.find((clip) => clip.id === id);
    if (!item) return send(res, 404, { error: "Klip bulunamadı." });
    const file = resolve(contentDir, item.dataFile);
    if (relative(contentDir, file).startsWith("..")) return send(res, 400, { error: "Geçersiz klip yolu." });
    const user = currentUser(req);
    if (!user && trialClip(clips)?.id !== id) return send(res, 401, { error: "Giriş yapmalısın." });
    const data = json(file);
    if (!user) {
      return send(res, 200, { title: data.title, youtubeId: data.youtubeId, groups: data.groups.slice(0, 2) });
    }
    return send(res, 200, data);
  }

  // ── GET /api/me ────────────────────────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/me") {
    const user = currentUser(req);
    return user
      ? send(res, 200, { user: publicUser(user) })
      : send(res, 401, { error: "Oturum bulunamadı." });
  }

  // Kişisel veri tutmadan yalnızca günlük toplamları artırır.
  if (req.method === "POST" && url.pathname === "/api/event") {
    if (!hasValidRequestOrigin(req)) return send(res, 403, { error: "Geçersiz istek kaynağı." });
    if (!checkRateLimit(`event:${ip}`, 30, 60_000)) return send(res, 429, { error: "Çok fazla istek." });
    const body = await readBody(req);
    if (!funnelSteps.includes(body.step)) return send(res, 400, { error: "Geçersiz adım." });
    if (!/bot|crawl|spider|headless|lighthouse/i.test(req.headers["user-agent"] || "bot")) recordFunnelStep(body.step, body.source);
    return send(res, 204, {});
  }

  if (req.method === "POST" && url.pathname === "/api/auth/resend-verification") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (user.email_verified) return send(res, 400, { error: "E-posta zaten doğrulanmış." });
    if (!checkRateLimit(`verify-email:${user.id}:${ip}`, 3, 60 * 60_000)) return send(res, 429, { error: "Doğrulama e-postası sınırına ulaştın." });
    const verifyToken = makeToken();
    database.prepare("INSERT INTO email_verifications (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(tokenHash(verifyToken), user.id, hourExpiry(), now());
    await sendEmail({ to: user.email, subject: "subscript. — E-posta adresini doğrula", html: `<p>Merhaba ${escapeHtml(user.display_name || user.name)},</p><a href="${appUrl}/api/auth/verify-email?token=${verifyToken}">E-postayı doğrula</a>` });
    return send(res, 200, { success: true });
  }

  if (req.method === "POST" && url.pathname === "/api/profile/action-code") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const action = String((await readBody(req)).action || "");
    if (!["export", "delete"].includes(action)) return send(res, 400, { error: "Geçersiz işlem." });
    if (!checkRateLimit(`action-code:${user.id}:${ip}`, 3, 60 * 60_000) || !checkRateLimit(`action-code-user:${user.id}`, 5, 60 * 60_000)) {
      return send(res, 429, { error: "Çok fazla kod isteği. Lütfen daha sonra tekrar dene." });
    }
    const sessionHash = tokenHash(extractToken(req));
    database.prepare("DELETE FROM account_action_codes WHERE session_hash = ?").run(sessionHash);
    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    const label = action === "delete" ? "hesap silme" : "veri dışa aktarma";
    const result = await sendEmail({ to: user.email, subject: `subscript. — ${label} kodun`, html: `<p>Merhaba ${escapeHtml(user.name)},</p><p>${label} işlemi için kodun: <strong>${code}</strong></p><p>Kod 10 dakika geçerlidir. Bu işlemi sen başlatmadıysan kodu paylaşma.</p>` });
    if (result.error || result.timeout) return send(res, 503, { error: "Doğrulama e-postası gönderilemedi." });
    database.prepare("INSERT OR REPLACE INTO account_action_codes (session_hash, user_id, action, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(sessionHash, user.id, action, tokenHash(`${sessionHash}:${user.id}:${user.email}:${action}:${code}`), new Date(Date.now() + 10 * 60_000).toISOString());
    return send(res, 200, { success: true, ...(process.env.NODE_ENV === "test" ? { testCode: code } : {}) });
  }

  if (req.method === "POST" && url.pathname === "/api/profile/export") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`export:${user.id}:${ip}`, 5, 60_000)) return send(res, 429, { error: "Çok fazla deneme. Lütfen bekle." });
    if (!verifyAccountAction(req, user, "export", await readBody(req))) return send(res, 400, { error: "Doğrulama bilgisi hatalı veya süresi dolmuş." });
    const progress = database.prepare("SELECT clip_id, group_index, completed, first_try, attempts, updated_at FROM user_progress WHERE user_id = ? ORDER BY updated_at DESC").all(user.id);
    return send(res, 200, { exportedAt: now(), profile: publicUser(user), progress });
  }

  if (req.method === "DELETE" && url.pathname === "/api/profile") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`delete-account:${user.id}:${ip}`, 5, 60_000)) return send(res, 429, { error: "Çok fazla deneme. Lütfen bekle." });
    if (!verifyAccountAction(req, user, "delete", await readBody(req))) return send(res, 400, { error: "Doğrulama bilgisi hatalı veya süresi dolmuş." });
    if (existsSync(mediaRequestsFile)) {
      const requests = json(mediaRequestsFile);
      if (!Array.isArray(requests)) throw new Error("İçerik önerileri geçersiz biçimde.");
      let changed = false;
      for (const request of requests) {
        if (request && request.userId === user.id) {
          request.userId = null;
          request.userEmail = null;
          changed = true;
        }
      }
      if (changed) writeAtomic(mediaRequestsFile, JSON.stringify(requests, null, 2));
    }
    database.prepare("DELETE FROM users WHERE id = ?").run(user.id);
    return send(res, 204, {}, clearAuthCookieHeader());
  }

  // ── DELETE /api/auth/session ───────────────────────────────────────────────
  if (req.method === "DELETE" && url.pathname === "/api/auth/session") {
    const token = extractToken(req);
    if (token) database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
    return send(res, 204, {}, clearAuthCookieHeader());
  }

  // ── POST /api/auth/register ────────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/auth/register") {
    if (process.env.NODE_ENV === "production" && !process.env.SMTP_HOST) {
      return send(res, 503, { error: "Kayıt şu anda kullanılamıyor. Lütfen daha sonra tekrar dene." });
    }
    // Rate limit: IP başına 10 istek/dakika
    if (!checkRateLimit(`register:${ip}`, 10, 60_000)) {
      return send(res, 429, { error: "Çok fazla istek. Lütfen 1 dakika bekleyiniz." });
    }

    const body     = await readBody(req);
    const email    = String(body.email    || "").trim().toLowerCase();
    const password = String(body.password || "");
    const name     = String(body.name     || "").trim();

    if (!name || name.length > 80 || email.length > 254 || !email.includes("@") || password.length < 8 || password.length > 128) {
      return send(res, 400, { error: "Ad, geçerli e-posta ve en az 8 karakterli şifre gerekli." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return send(res, 400, { error: "Geçerli bir e-posta adresi gerekli." });
    }
    const pending = findUserByEmail(email);
    if (pending?.email_verified) {
      return send(res, 409, { error: "Bu e-posta zaten kayıtlı. Giriş yapabilir veya şifreni sıfırlayabilirsin." });
    }
    const nameOwner = findUserByName(name);
    if (nameOwner && nameOwner.id !== pending?.id) {
      return send(res, 409, { error: "Bu kullanıcı adı zaten kullanılıyor." });
    }
    if (pending) {
      if (!checkRateLimit(`resend-code-user:${pending.id}`, 3, 60 * 60_000)) return send(res, 429, { error: "Kod gönderme sınırına ulaştın. Bir saat sonra tekrar dene." });
      const code = await sendVerificationCode({ id: pending.id, name, email });
      if (!code) return send(res, 503, { error: "Doğrulama e-postası gönderilemedi. Lütfen tekrar dene." });
      database.prepare("UPDATE users SET name = ?, password_hash = ? WHERE id = ? AND email_verified = 0").run(name, hashPassword(password), pending.id);
      return send(res, 201, { verificationRequired: true, name, ...(process.env.NODE_ENV === "test" ? { testCode: code } : {}) });
    }

    const userId = randomBytes(12).toString("hex");
    const createdAt = now();
    database.prepare(`
      INSERT INTO users (id, name, email, password_hash, level, created_at, email_verified, signup_source)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)
    `).run(userId, name, email, hashPassword(password), null, createdAt, normalizeSource(body.source));

    const code = await sendVerificationCode({ id: userId, name, email });
    if (!code) {
      database.prepare("DELETE FROM users WHERE id = ?").run(userId);
      return send(res, 503, { error: "Doğrulama e-postası gönderilemedi. Lütfen tekrar dene." });
    }
    return send(res, 201, { verificationRequired: true, name, ...(process.env.NODE_ENV === "test" ? { testCode: code } : {}) });
  }

  // ── POST /api/auth/login ───────────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/auth/login") {
    // Rate limit: IP başına 5 istek/dakika (login için daha sıkı)
    if (!checkRateLimit(`login:${ip}`, 5, 60_000)) {
      return send(res, 429, { error: "Çok fazla istek. Lütfen 1 dakika bekleyiniz." });
    }

    const body = await readBody(req);
    const user = findUserByLogin(body.name);
    if (!user || !validPassword(String(body.password || ""), user.password_hash)) {
      return send(res, 401, { error: "E-posta, kullanıcı adı veya şifre hatalı." });
    }
    if (!user.email_verified) return send(res, 403, { error: "E-posta adresini doğrulamalısın.", verificationRequired: true });
    const sessionToken = createSession(user.id);
    return send(res, 200, { user: publicUser(user) }, authCookieHeader(sessionToken));
  }

  if (req.method === "POST" && url.pathname === "/api/auth/verify-code") {
    if (!checkRateLimit(`verify-code-ip:${ip}`, 30, 60_000)) return send(res, 429, { error: "Çok fazla deneme. Lütfen bekle." });
    const body = await readBody(req);
    const user = findUserByLogin(body.name);
    const code = String(body.code || "").trim();
    // Aynı e-postayla başka biri yeniden kayıt başlattıysa onun şifresi onaylanmasın.
    if (user && body.password && !validPassword(String(body.password), user.password_hash)) {
      return send(res, 400, { error: "Kod geçersiz veya süresi dolmuş. Yeniden kayıt olmayı dene." });
    }
    if (!user || user.email_verified || !/^\d{6}$/.test(code)) return send(res, 400, { error: "Kod geçersiz veya süresi dolmuş." });
    const attempt = database.prepare("UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ? AND expires_at > ? AND attempts < 5")
      .run(user.id, now());
    if (!attempt.changes) return send(res, 400, { error: "Kod geçersiz veya süresi dolmuş. Yeni kod iste." });
    const record = database.prepare("SELECT code_hash FROM email_codes WHERE user_id = ?").get(user.id);
    if (record.code_hash !== tokenHash(`${user.id}:${code}`)) return send(res, 400, { error: "Kod geçersiz veya süresi dolmuş." });
    database.prepare("UPDATE users SET email_verified = 1, verified_at = ? WHERE id = ?").run(now(), user.id);
    database.prepare("DELETE FROM email_codes WHERE user_id = ?").run(user.id);
    const verifiedUser = findUserByEmail(user.email);
    return send(res, 200, { user: publicUser(verifiedUser) }, authCookieHeader(createSession(user.id)));
  }

  if (req.method === "POST" && url.pathname === "/api/auth/resend-code") {
    if (!checkRateLimit(`resend-code-ip:${ip}`, 5, 60_000)) return send(res, 429, { error: "Çok fazla istek. Lütfen bekle." });
    const body = await readBody(req);
    const user = findUserByLogin(body.name);
    if (!user || !validPassword(String(body.password || ""), user.password_hash) || user.email_verified) {
      return send(res, 400, { error: "Kullanıcı adı veya şifre geçersiz." });
    }
    if (!checkRateLimit(`resend-code-user:${user.id}`, 3, 60 * 60_000)) return send(res, 429, { error: "Kod gönderme sınırına ulaştın." });
    const code = await sendVerificationCode(user);
    if (!code) return send(res, 503, { error: "Doğrulama kodu gönderilemedi." });
    return send(res, 200, { success: true, ...(process.env.NODE_ENV === "test" ? { testCode: code } : {}) });
  }

  // ── GET /api/auth/verify-email?token=... ──────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/auth/verify-email") {
    const verifyToken = url.searchParams.get("token") || "";
    if (!verifyToken) return send(res, 400, { error: "Token gerekli." });

    const record = database.prepare(
      "SELECT * FROM email_verifications WHERE token = ?"
    ).get(tokenHash(verifyToken));

    if (!record) return send(res, 400, { error: "Geçersiz doğrulama token'ı." });
    if (record.expires_at < now()) {
      return send(res, 400, { error: "Bu doğrulama bağlantısı süresi dolmuş." });
    }

    const verifiedAt = now();
    database.prepare(
      "UPDATE users SET email_verified = 1, verified_at = ? WHERE id = ?"
    ).run(verifiedAt, record.user_id);
    database.prepare("DELETE FROM email_verifications WHERE token = ?").run(tokenHash(verifyToken));

    return send(res, 200, { success: true, message: "E-posta doğrulandı." });
  }

  // ── POST /api/auth/forgot-password ────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/auth/forgot-password") {
    if (!checkRateLimit(`forgot:${ip}`, 5, 60_000)) {
      return send(res, 429, { error: "Çok fazla istek. Lütfen 1 dakika bekleyiniz." });
    }

    const body  = await readBody(req);
    const email = String(body.email || "").trim().toLowerCase();

    // Kullanıcı bulunsun ya da bulunmasın aynı yanıtı dön (user enumeration önleme)
    const user = findUserByEmail(email);
    let resetTokenForTest = "";
    if (user) {
      const resetToken = makeToken();
      resetTokenForTest = resetToken;
      database.prepare(`
        INSERT INTO password_resets (token, user_id, expires_at, used, created_at)
        VALUES (?, ?, ?, 0, ?)
      `).run(tokenHash(resetToken), user.id, hourExpiry(), now());

      await sendEmail({
        to: email,
        subject: "subscript. — Şifrenizi sıfırlayın",
        html: `<p>Merhaba ${escapeHtml(user.name)},</p><p>Şifrenizi sıfırlamak için tıklayın: <a href="${appUrl}/reset-password?token=${resetToken}">Şifreyi Sıfırla</a></p><p>Bu link 1 saat geçerlidir. Eğer bu isteği siz yapmadıysanız bu e-postayı görmezden gelebilirsiniz.</p>`
      });
    }

    return send(res, 200, {
      success: true,
      message: "Eğer bu e-posta kayıtlıysa, sıfırlama bağlantısı gönderildi.",
      ...(process.env.NODE_ENV === "test" && user ? { resetToken: resetTokenForTest } : {})
    });
  }

  // ── POST /api/auth/reset-password ─────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/auth/reset-password") {
    if (!checkRateLimit(`reset:${ip}`, 5, 60_000)) {
      return send(res, 429, { error: "Çok fazla istek. Lütfen 1 dakika bekleyiniz." });
    }

    const body       = await readBody(req);
    const resetToken = String(body.token    || "").trim();
    const password   = String(body.password || "");

    if (!resetToken) return send(res, 400, { error: "Token gerekli." });
    if (password.length < 8) return send(res, 400, { error: "Şifre en az 8 karakter olmalı." });

    const record = database.prepare(
      "SELECT * FROM password_resets WHERE token = ?"
    ).get(tokenHash(resetToken));

    if (!record)         return send(res, 400, { error: "Geçersiz şifre sıfırlama token'ı." });
    if (record.used)     return send(res, 400, { error: "Bu token zaten kullanılmış." });
    if (record.expires_at < now()) return send(res, 400, { error: "Bu bağlantının süresi dolmuş." });

    // Şifreyi güncelle
    database.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .run(hashPassword(password), record.user_id);
    // Token'ı kullanıldı olarak işaretle
    database.prepare("UPDATE password_resets SET used = 1 WHERE token = ?")
      .run(tokenHash(resetToken));
    // Kullanıcının tüm oturumlarını sil (güvenlik)
    database.prepare("DELETE FROM sessions WHERE user_id = ?").run(record.user_id);

    return send(res, 200, { success: true });
  }

  // ── POST /api/progress ────────────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/progress") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`progress:${user.id}:${ip}`, 120, 60_000)) {
      return send(res, 429, { error: "Çok fazla ilerleme isteği. Lütfen biraz bekleyiniz." });
    }

    const body       = await readBody(req);
    const clipId     = String(body.clipId     || "").trim();
    const groupIndex = Number(body.groupIndex ?? -1);
    const completed  = body.completed  ? 1 : 0;
    const firstTry   = body.firstTry   ? 1 : 0;
    const attempts   = Number(body.attempts   || 1);
    const clip       = catalog().find((item) => item.id === clipId);

    if (!clipId || !clip) {
      return send(res, 400, { error: "Geçerli bir clipId gerekli." });
    }
    if (!Number.isInteger(groupIndex) || groupIndex < 0) {
      return send(res, 400, { error: "Geçerli bir groupIndex gerekli." });
    }
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 100) {
      return send(res, 400, { error: "Geçersiz deneme sayısı." });
    }
    const clipFile = resolve(contentDir, clip.dataFile);
    if (relative(contentDir, clipFile).startsWith("..") || !existsSync(clipFile)) {
      return send(res, 400, { error: "Klip verisi bulunamadı." });
    }
    const clipData = json(clipFile);
    if (!Array.isArray(clipData.groups) || groupIndex >= clipData.groups.length) {
      return send(res, 400, { error: "Geçersiz parça numarası." });
    }

    const progressRevision = body.progressRevision ?? 0;
    if (progressRevision !== clipProgressRevision(user.id, clipId)) {
      return send(res, 409, { error: "Bu klibin ilerlemesi sıfırlandı. Yeniden çalışmak için klibi tekrar aç." });
    }

    const entitlement = entitlementFor(user);
    if (Number.isFinite(entitlement.dailyDistinctClips)) {
      const usageDate = applicationDate();
      const alreadyUsed = database.prepare(`
        SELECT 1 FROM daily_clip_usage
        WHERE user_id = ? AND usage_date = ? AND clip_id = ?
      `).get(user.id, usageDate, clipId);
      if (!alreadyUsed) {
        const usedCount = database.prepare(`
          SELECT COUNT(*) AS count FROM daily_clip_usage
          WHERE user_id = ? AND usage_date = ?
        `).get(user.id, usageDate).count;
        if (usedCount >= entitlement.dailyDistinctClips) {
          return send(res, 403, { error: `Ücretsiz planda günlük ${entitlement.dailyDistinctClips} klip sınırına ulaştın.` });
        }
        database.prepare(`
          INSERT INTO daily_clip_usage (user_id, usage_date, clip_id) VALUES (?, ?, ?)
        `).run(user.id, usageDate, clipId);
        database.prepare("UPDATE users SET daily_clips_used = ?, last_active_date = ? WHERE id = ?")
          .run(usedCount + 1, usageDate, user.id);
      }
    }

    const existing = database.prepare(
      "SELECT id FROM user_progress WHERE user_id = ? AND clip_id = ? AND group_index = ?"
    ).get(user.id, clipId, groupIndex);

    if (existing) {
      database.prepare(`
        UPDATE user_progress
        SET completed = ?, first_try = ?, attempts = ?, updated_at = ?
        WHERE user_id = ? AND clip_id = ? AND group_index = ?
      `).run(completed, firstTry, attempts, now(), user.id, clipId, groupIndex);
    } else {
      database.prepare(`
        INSERT INTO user_progress (id, user_id, clip_id, group_index, completed, first_try, attempts, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(randomBytes(8).toString("hex"), user.id, clipId, groupIndex, completed, firstTry, attempts, now());
    }

    return send(res, 200, { success: true });
  }

  // ── GET & DELETE /api/progress/:clipId ──────────────────────────────────────
  if (["GET", "DELETE"].includes(req.method) && /^\/api\/progress\/[^/]+$/.test(path)) {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });

    let clipId;
    try {
      clipId = decodeURIComponent(path.slice("/api/progress/".length));
    } catch {
      return send(res, 400, { error: "Geçersiz klip kimliği." });
    }
    if (req.method === "DELETE") {
      if (!catalog().some((clip) => clip.id === clipId)) {
        return send(res, 404, { error: "Klip bulunamadı." });
      }
      database.exec("BEGIN IMMEDIATE");
      let progressRevision;
      try {
        progressRevision = database.prepare(`
          INSERT INTO user_clip_progress_resets (user_id, clip_id, revision)
          VALUES (?, ?, 1)
          ON CONFLICT(user_id, clip_id) DO UPDATE SET revision = revision + 1
          RETURNING revision
        `).get(user.id, clipId).revision;
        database.prepare("DELETE FROM user_progress WHERE user_id = ? AND clip_id = ?")
          .run(user.id, clipId);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      return send(res, 200, { success: true, progressRevision });
    }

    const rows = database.prepare(`
      SELECT group_index, completed, first_try, attempts, updated_at
      FROM user_progress
      WHERE user_id = ? AND clip_id = ?
      ORDER BY group_index ASC
    `).all(user.id, clipId);

    return send(res, 200, { progress: rows, progressRevision: clipProgressRevision(user.id, clipId) });
  }

  // ── GET /api/stats ────────────────────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/stats") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });

    const rows = database.prepare(`
      SELECT clip_id, group_index, completed, first_try, attempts, updated_at
      FROM user_progress
      WHERE user_id = ?
      ORDER BY updated_at ASC
    `).all(user.id);

    const totalCompleted = rows.filter((r) => r.completed).length;
    const totalAttempts  = rows.reduce((acc, r) => acc + (r.attempts || 1), 0);
    const firstTryCount  = rows.filter((r) => r.completed && r.first_try).length;
    const accuracy       = totalCompleted > 0
      ? Math.round((firstTryCount / totalCompleted) * 100)
      : 0;

    // Her tamamlanan group yaklaşık 1.5 dakika = pratik tahmin
    const totalMinutes = +(totalCompleted * 1.5).toFixed(1);

    // Basit streak hesabı: ardışık günlerde tamamlanan bölüm var mı?
    let currentStreak = 0;
    const daySet = new Set(
      rows
        .filter((r) => r.completed)
        .map((r) => applicationDate(new Date(r.updated_at)))
    );
    const todayKey = applicationDate();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = applicationDate(yesterday);
    const lastActiveDate = [...daySet].sort().at(-1) || null;
    const isReturnDay = Boolean(lastActiveDate && lastActiveDate < yesterdayKey);
    const dailyGoalMinutes = Number(user.daily_minutes || 10);
    const todayCompleted = rows.filter((row) => row.completed && applicationDate(new Date(row.updated_at)) === todayKey).length;
    const todayMinutes = +(todayCompleted * 1.5).toFixed(1);
    const dailyGoalPercent = Math.min(100, Math.round((todayMinutes / dailyGoalMinutes) * 100));
    const [year, month, day] = todayKey.split("-").map(Number);
    const utcToday = new Date(Date.UTC(year, month - 1, day));
    utcToday.setUTCDate(utcToday.getUTCDate() - ((utcToday.getUTCDay() + 6) % 7));
    const week = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(utcToday.getTime() + index * 86400000).toISOString().slice(0, 10);
      return { date, active: daySet.has(date), today: date === todayKey };
    });
    const weeklyActiveDays = week.filter(day => day.active).length;
    const weeklyGoal = 3;
    const today    = new Date();
    let checkDate  = new Date(today);
    while (daySet.has(applicationDate(checkDate))) {
      currentStreak++;
      checkDate.setDate(checkDate.getDate() - 1);
    }

    let longestStreak = 0;
    let consecutiveDays = 0;
    let previousDay = null;
    for (const date of [...daySet].sort()) {
      const day = Date.parse(date);
      consecutiveDays = day - previousDay === 86_400_000 ? consecutiveDays + 1 : 1;
      longestStreak = Math.max(longestStreak, consecutiveDays);
      previousDay = day;
    }

    const completionPoints = totalCompleted * 10;
    const firstTryBonusPoints = firstTryCount * 5;
    const totalPoints = completionPoints + firstTryBonusPoints;
    const lastProgress = [...rows].reverse().find((row) => row.completed) || null;
    const lastClip = lastProgress
      ? catalog().find((clip) => clip.id === lastProgress.clip_id)
      : null;

    return send(res, 200, {
      totalCompleted,
      accuracy,
      totalMinutes,
      currentStreak,
      longestStreak,
      totalPoints,
      completionPoints,
      firstTryBonusPoints,
      todayCompleted,
      todayMinutes,
      dailyGoalMinutes,
      dailyGoalPercent,
      lastActiveDate,
      isReturnDay,
      week,
      weeklyActiveDays,
      weeklyGoal,
      lastProgress: lastProgress
        ? {
            clipId: lastProgress.clip_id,
            clipTitle: lastClip?.title || lastProgress.clip_id,
            groupIndex: lastProgress.group_index,
            updatedAt: lastProgress.updated_at
          }
        : null
    });
  }

  // ── Review queue: yalnızca kullanıcının yanlış yaptığı boşluklar ──────────
  if (req.method === "GET" && url.pathname === "/api/review-items") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const items = database.prepare(`
      SELECT clip_id, group_index, word, wrong_count, last_wrong_at, review_interval_days, next_review_at
      FROM user_review_items
      WHERE user_id = ? AND COALESCE(next_review_at, last_wrong_at) <= ?
      ORDER BY COALESCE(next_review_at, last_wrong_at) ASC LIMIT 8
    `).all(user.id, now()).map((item) => ({
      ...item,
      intervalDays: item.review_interval_days || 1,
      nextReviewAt: item.next_review_at || item.last_wrong_at,
      clipTitle: catalog().find((clip) => clip.id === item.clip_id)?.title || item.clip_id
    }));
    return send(res, 200, { items });
  }

  if (req.method === "POST" && url.pathname === "/api/review-items") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`review-items:${user.id}:${ip}`, 30, 60_000)) return send(res, 429, { error: "Çok fazla tekrar isteği. Lütfen biraz bekle." });
    const body = await readBody(req);
    const clipId = String(body.clipId || "").trim();
    const groupIndex = Number(body.groupIndex);
    const clip = catalog().find((item) => item.id === clipId);
    const words = [...new Set((Array.isArray(body.words) ? body.words : [])
      .map((word) => String(word || "").toLowerCase().replace(/[^a-z']/g, "").trim())
      .filter((word) => word.length > 0 && word.length <= 40))].slice(0, 12);
    if (!clip || !Number.isInteger(groupIndex) || groupIndex < 0 || !words.length) return send(res, 400, { error: "Geçerli tekrar verisi gerekli." });
    const clipData = json(resolve(contentDir, clip.dataFile));
    if (!Array.isArray(clipData.groups) || groupIndex >= clipData.groups.length) return send(res, 400, { error: "Geçersiz parça numarası." });
    const entitlement = entitlementFor(user);
    const reviewCount = database.prepare("SELECT COUNT(*) AS count FROM user_review_items WHERE user_id = ?").get(user.id).count;
    const existingWords = database.prepare("SELECT word FROM user_review_items WHERE user_id = ? AND clip_id = ? AND group_index = ?").all(user.id, clipId, groupIndex).map((item) => item.word);
    const newWords = words.filter((word) => !existingWords.includes(word));
    if (Number.isFinite(entitlement.reviewItems) && reviewCount + newWords.length > entitlement.reviewItems) {
      return send(res, 403, { error: `Ücretsiz planda en fazla ${entitlement.reviewItems} tekrar öğesi tutabilirsin. Pro ile sınırsız tekrar kuyruğuna geç.` });
    }
    const recordedAt = now();
    const firstReviewAt = new Date(Date.now() + 86_400_000).toISOString();
    const upsert = database.prepare(`
      INSERT INTO user_review_items (user_id, clip_id, group_index, word, wrong_count, last_wrong_at, review_interval_days, next_review_at)
      VALUES (?, ?, ?, ?, 1, ?, 1, ?)
      ON CONFLICT(user_id, clip_id, group_index, word)
      DO UPDATE SET wrong_count = wrong_count + 1,
        last_wrong_at = excluded.last_wrong_at,
        review_interval_days = 1,
        next_review_at = excluded.next_review_at
    `);
    for (const word of words) upsert.run(user.id, clipId, groupIndex, word, recordedAt, firstReviewAt);
    return send(res, 200, { success: true, saved: words.length });
  }

  if (req.method === "POST" && url.pathname === "/api/review-items/complete") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`review-complete:${user.id}:${ip}`, 30, 60_000)) return send(res, 429, { error: "Çok fazla tekrar isteği. Lütfen biraz bekle." });
    const body = await readBody(req);
    const clipId = String(body.clipId || "").trim();
    const groupIndex = Number(body.groupIndex);
    if (!catalog().some((item) => item.id === clipId) || !Number.isInteger(groupIndex) || groupIndex < 0) return send(res, 400, { error: "Geçerli tekrar öğesi gerekli." });

    const reviewItems = database.prepare(`
      SELECT word, review_interval_days FROM user_review_items
      WHERE user_id = ? AND clip_id = ? AND group_index = ?
        AND COALESCE(next_review_at, last_wrong_at) <= ?
    `).all(user.id, clipId, groupIndex, now());
    const intervals = [1, 3, 7, 14];
    const schedule = database.prepare(`
      UPDATE user_review_items SET review_interval_days = ?, next_review_at = ?
      WHERE user_id = ? AND clip_id = ? AND group_index = ? AND word = ?
    `);
    let longestInterval = 0;
    for (const item of reviewItems) {
      const nextInterval = intervals.find((days) => days > Number(item.review_interval_days || 1)) || 14;
      const nextReviewAt = new Date(Date.now() + nextInterval * 86_400_000).toISOString();
      schedule.run(nextInterval, nextReviewAt, user.id, clipId, groupIndex, item.word);
      longestInterval = Math.max(longestInterval, nextInterval);
    }
    return send(res, 200, { success: true, scheduled: reviewItems.length, nextReviewInDays: longestInterval || null });
  }

  if (req.method === "DELETE" && url.pathname === "/api/review-items") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const body = await readBody(req);
    const clipId = String(body.clipId || "").trim();
    const groupIndex = Number(body.groupIndex);
    if (!catalog().some((item) => item.id === clipId) || !Number.isInteger(groupIndex) || groupIndex < 0) return send(res, 400, { error: "Geçerli tekrar öğesi gerekli." });
    database.prepare("DELETE FROM user_review_items WHERE user_id = ? AND clip_id = ? AND group_index = ?")
      .run(user.id, clipId, groupIndex);
    return send(res, 200, { success: true });
  }

  // ── Kaydedilenler: kelime, cümle ve klipler ───────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/saved-items") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const savedItems = database.prepare(`
      SELECT saved.*, review.review_interval_days, review.next_review_at
      FROM user_saved_items AS saved
      LEFT JOIN user_review_items AS review
        ON saved.item_type = 'word'
        AND review.user_id = saved.user_id
        AND review.clip_id = saved.clip_id
        AND review.group_index = saved.group_index
        AND review.word = saved.content
      WHERE saved.user_id = ?
      ORDER BY saved.updated_at DESC
      LIMIT 100
    `).all(user.id).map((item) => {
      const nextReviewAt = item.next_review_at || null;
      const millisecondsUntilReview = nextReviewAt ? new Date(nextReviewAt).getTime() - Date.now() : null;
      const reviewStatus = !nextReviewAt
        ? null
        : millisecondsUntilReview <= 0 ? "Şimdi tekrar et" : `${Math.max(1, Math.ceil(millisecondsUntilReview / 86_400_000))} gün sonra tekrar`;
      return {
        id: item.id, itemType: item.item_type, clipId: item.clip_id, groupIndex: item.group_index,
        content: item.content, exampleText: item.example_text || "", note: item.note || "",
        createdAt: item.created_at, updatedAt: item.updated_at,
        clipTitle: catalog().find((clip) => clip.id === item.clip_id)?.title || item.clip_id,
        reviewStatus, nextReviewAt, intervalDays: item.review_interval_days || null
      };
    });
    return send(res, 200, { items: savedItems });
  }

  if (req.method === "POST" && url.pathname === "/api/saved-items") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`saved-items:${user.id}:${ip}`, 40, 60_000)) return send(res, 429, { error: "Çok fazla kayıt isteği. Lütfen biraz bekle." });
    const body = await readBody(req);
    const itemType = String(body.itemType || "").trim();
    const clipId = String(body.clipId || "").trim();
    const groupIndex = itemType === "clip" ? -1 : Number(body.groupIndex);
    const clip = catalog().find((item) => item.id === clipId);
    if (!clip || !new Set(["word", "sentence", "clip"]).has(itemType)) return send(res, 400, { error: "Geçerli bir kayıt türü gerekli." });

    let content = "";
    let exampleText = "";
    if (itemType === "clip") {
      content = clip.title;
    } else {
      const clipData = json(resolve(contentDir, clip.dataFile));
      const group = Array.isArray(clipData.groups) && Number.isInteger(groupIndex) ? clipData.groups[groupIndex] : null;
      if (!group || !Array.isArray(group.sentences)) return send(res, 400, { error: "Geçerli bir klip parçası gerekli." });
      const requestedContent = String(body.content || "").trim();
      if (itemType === "word") {
        const validWords = new Set(group.sentences.flatMap((sentence) =>
          (sentence.blankIndexes || []).map((index) => String(sentence.text || "").split(" ")[index] || "")
        ).map((word) => word.toLowerCase().replace(/[^a-z']/g, "")).filter(Boolean));
        content = requestedContent.toLowerCase().replace(/[^a-z']/g, "");
        if (!validWords.has(content)) return send(res, 400, { error: "Bu kelime seçili parçada bulunmuyor." });
        exampleText = group.sentences.find((sentence) => String(sentence.text || "").toLowerCase().includes(content))?.text || "";
      } else {
        const sentence = group.sentences.find((entry) => entry.text === requestedContent);
        if (!sentence) return send(res, 400, { error: "Bu cümle seçili parçada bulunmuyor." });
        content = sentence.text;
        exampleText = sentence.text;
      }
    }

    const timestamp = now();
    const id = randomBytes(16).toString("hex");
    const existing = database.prepare("SELECT 1 FROM user_saved_items WHERE user_id = ? AND item_type = ? AND clip_id = ? AND group_index = ? AND content = ?").get(user.id, itemType, clipId, groupIndex, content);
    const entitlement = entitlementFor(user);
    const savedCount = database.prepare("SELECT COUNT(*) AS count FROM user_saved_items WHERE user_id = ?").get(user.id).count;
    if (!existing && Number.isFinite(entitlement.savedItems) && savedCount >= entitlement.savedItems) {
      return send(res, 403, { error: `Ücretsiz planda en fazla ${entitlement.savedItems} kayıt tutabilirsin. Pro ile sınırsız kayda geç.` });
    }
    database.prepare(`
      INSERT INTO user_saved_items (id, user_id, item_type, clip_id, group_index, content, example_text, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, item_type, clip_id, group_index, content)
      DO UPDATE SET updated_at = excluded.updated_at
    `).run(id, user.id, itemType, clipId, groupIndex, content, exampleText, timestamp, timestamp);
    const item = database.prepare(`
      SELECT id, item_type, content, note FROM user_saved_items
      WHERE user_id = ? AND item_type = ? AND clip_id = ? AND group_index = ? AND content = ?
    `).get(user.id, itemType, clipId, groupIndex, content);
    return send(res, 200, { success: true, item: { id: item.id, itemType: item.item_type, content: item.content, note: item.note || "" } });
  }

  const savedItemMatch = url.pathname.match(/^\/api\/saved-items\/([a-f0-9]{32})$/);
  if (savedItemMatch && req.method === "PATCH") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const body = await readBody(req);
    const note = String(body.note || "").trim();
    if (note.length > 280) return send(res, 400, { error: "Not en fazla 280 karakter olabilir." });
    const result = database.prepare("UPDATE user_saved_items SET note = ?, updated_at = ? WHERE id = ? AND user_id = ?")
      .run(note, now(), savedItemMatch[1], user.id);
    if (!result.changes) return send(res, 404, { error: "Kayıt bulunamadı." });
    return send(res, 200, { success: true, note });
  }

  if (savedItemMatch && req.method === "DELETE") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const result = database.prepare("DELETE FROM user_saved_items WHERE id = ? AND user_id = ?").run(savedItemMatch[1], user.id);
    if (!result.changes) return send(res, 404, { error: "Kayıt bulunamadı." });
    return send(res, 200, { success: true });
  }

  // ── Sonraki klip: seviyeye uygun, başlanmamış içerik öncelikli ───────────
  if (req.method === "GET" && url.pathname === "/api/recommendations/next") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const exclude = String(url.searchParams.get("exclude") || "");
    const started = new Set(database.prepare("SELECT DISTINCT clip_id FROM user_progress WHERE user_id = ? AND completed = 1").all(user.id).map((row) => row.clip_id));
    const available = catalog().filter((clip) => clip.id !== exclude);
    const matchingLevel = available.filter((clip) => clip.level === user.level);
    const pool = matchingLevel.length ? matchingLevel : available;
    const recommendation = pool.find((clip) => !started.has(clip.id)) || pool[0] || null;
    return send(res, 200, {
      recommendation,
      reason: recommendation && recommendation.level === user.level ? "Seviyene uygun yeni bir klip" : "Sıradaki dinleme önerin"
    });
  }

  // ── POST /api/profile/level ───────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/profile/level") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`profile-level:${user.id}:${ip}`, 20, 60_000)) {
      return send(res, 429, { error: "Çok fazla profil isteği. Lütfen biraz bekleyiniz." });
    }
    const level = String((await readBody(req)).level || "").toUpperCase();
    if (!["A1", "A2", "B1", "B2", "C1"].includes(level)) {
      return send(res, 400, { error: "Geçersiz seviye." });
    }
    database.prepare("UPDATE users SET level = ? WHERE id = ?").run(level, user.id);
    const updatedUser = database.prepare(
      "SELECT id, name, email, level, created_at, email_verified, verified_at FROM users WHERE id = ?"
    ).get(user.id);
    return send(res, 200, { user: publicUser(updatedUser) });
  }

  // ── POST /api/profile/learning-preferences ───────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/profile/learning-preferences") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`learning-preferences:${user.id}:${ip}`, 20, 60_000)) {
      return send(res, 429, { error: "Çok fazla profil isteği. Lütfen biraz bekleyiniz." });
    }
    const body = await readBody(req);
    const learningGoal = String(body.learningGoal || "").trim();
    const dailyMinutes = Number(body.dailyMinutes);
    if (!allowedLearningGoals.has(learningGoal)) {
      return send(res, 400, { error: "Geçerli bir öğrenme hedefi seçmelisin." });
    }
    if (!allowedDailyMinutes.has(dailyMinutes)) {
      return send(res, 400, { error: "Geçerli bir günlük çalışma süresi seçmelisin." });
    }
    database.prepare("UPDATE users SET learning_goal = ?, daily_minutes = ? WHERE id = ?")
      .run(learningGoal, dailyMinutes, user.id);
    const updated = database.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
    return send(res, 200, { success: true, user: publicUser(updated) });
  }

  // ── POST /api/profile/favorite-media ───────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/profile/favorite-media") {
    if (!checkRateLimit(`favorite-media:${ip}`, 10, 60_000)) {
      return send(res, 429, { error: "Çok fazla istek. Lütfen biraz bekleyiniz." });
    }
    const body = await readBody(req);
    const media = String(body.media || "").trim();
    const user = currentUser(req);
    if (media.length > 200) {
      return send(res, 400, { error: "Medya adı 200 karakterden kısa olmalı." });
    }
    if (media) {
      const requests = existsSync(mediaRequestsFile) ? json(mediaRequestsFile) : [];
      if (!Array.isArray(requests)) throw new Error("İçerik önerileri geçersiz biçimde.");
      requests.push({
        media,
        userId: user?.id || null,
        userEmail: user?.email || null,
        date: new Date().toISOString()
      });
      writeAtomic(mediaRequestsFile, JSON.stringify(requests, null, 2));
    }
    return send(res, 200, { ok: true, saved: media });
  }

  // ── POST /api/admin/clips ─────────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/admin/clips") {
    const user = currentUser(req);
    if (!isAdmin(user)) {
      return send(res, 403, { error: "Bu işlem yalnızca admin içindir." });
    }
    const body     = await readBody(req);
    const metadataError = validateClipMetadata(body);
    if (metadataError) return send(res, 400, { error: metadataError });
    const clips = catalog();
    if (clips.some((clip) => clip.id === body.id)) {
      return send(res, 409, { error: "Bu klip id'si zaten kullanılıyor." });
    }
    const item = {
      id:        String(body.id).trim(),
      title:     String(body.title).trim(),
      level:     String(body.level).toUpperCase(),
      youtubeId: String(body.youtubeId).trim(),
      dataFile:  String(body.dataFile).trim()
    };
    writeAtomic(join(contentDir, "clips.json"), JSON.stringify([...clips, item], null, 2) + "\n");
    return send(res, 201, { clip: item });
  }

  // ── DELETE /api/admin/clips/:id ───────────────────────────────────────────
  if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/clips/")) {
    const user = currentUser(req);
    if (!isAdmin(user)) {
      return send(res, 403, { error: "Bu işlem yalnızca admin içindir." });
    }
    const id = decodeURIComponent(url.pathname.slice("/api/admin/clips/".length));
    const clips = catalog();
    const filtered = clips.filter((c) => c.id !== id);
    if (clips.length === filtered.length) {
      return send(res, 404, { error: "Klip bulunamadı." });
    }
    writeAtomic(join(contentDir, "clips.json"), JSON.stringify(filtered, null, 2) + "\n");
    return send(res, 200, { success: true, remaining: filtered.length });
  }

  // ── PUT /api/admin/clips/:id (Cümle & Klip Düzenleme) ──────────────────────
  if (req.method === "PUT" && url.pathname.startsWith("/api/admin/clips/")) {
    const user = currentUser(req);
    if (!isAdmin(user)) {
      return send(res, 403, { error: "Bu işlem yalnızca admin içindir." });
    }
    const id = decodeURIComponent(url.pathname.slice("/api/admin/clips/".length));
    const clips = catalog();
    const item = clips.find((clip) => clip.id === id);
    if (!item) return send(res, 404, { error: "Klip bulunamadı." });

    const file = resolve(contentDir, item.dataFile);
    if (relative(contentDir, file).startsWith("..")) return send(res, 400, { error: "Geçersiz dosya yolu." });
    if (!existsSync(file)) return send(res, 404, { error: "Klip veri dosyası bulunamadı." });

    const body = await readBody(req);
    const existingData = json(file);
    if (body.title !== undefined && (!String(body.title).trim() || String(body.title).trim().length > 120)) {
      return send(res, 400, { error: "Klip başlığı 1-120 karakter arasında olmalı." });
    }
    if (body.level !== undefined && !allowedLevels.has(String(body.level).toUpperCase())) {
      return send(res, 400, { error: "Geçersiz seviye." });
    }
    if (body.groups !== undefined) {
      const groupsError = validateGroups(body.groups);
      if (groupsError) return send(res, 400, { error: groupsError });
    }

    if (Array.isArray(body.groups)) {
      existingData.groups = body.groups;

      const totalSentences = body.groups.reduce((acc, g) => acc + (g.sentences ? g.sentences.length : 0), 0);
      const catIdx = clips.findIndex((c) => c.id === id);
      if (catIdx !== -1) {
        clips[catIdx].sentenceCount = totalSentences;
        clips[catIdx].groupCount = body.groups.length;
        if (body.title) clips[catIdx].title = String(body.title);
        if (body.level) clips[catIdx].level = String(body.level).toUpperCase();
        writeAtomic(join(contentDir, "clips.json"), JSON.stringify(clips, null, 2) + "\n");
      }

      // TXT transkriptini de güncelle
      try {
        const txtFile = file.replace(/\.json$/, ".txt");
        const allSentenceTexts = [];
        for (const g of body.groups) {
          if (Array.isArray(g.sentences)) {
            for (const s of g.sentences) {
              if (s.text) allSentenceTexts.push(s.text);
            }
          }
        }
        writeAtomic(txtFile, allSentenceTexts.join("\n"));
      } catch {}
    }

    if (body.title) existingData.title = String(body.title);
    if (body.level) existingData.level = String(body.level).toUpperCase();

    writeAtomic(file, JSON.stringify(existingData, null, 2) + "\n");
    return send(res, 200, { success: true, message: "Klip başarıyla güncellendi.", clip: existingData });
  }

  // ── GET /api/admin/overview ───────────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/admin/overview") {
    const user = currentUser(req);
    if (!isAdmin(user)) {
      return send(res, 403, { error: "Yetkisiz erişim." });
    }
    database.prepare("DELETE FROM visitor_entries WHERE visited_at <= ?").run(new Date(Date.now() - 30 * 86400_000).toISOString());
    const uniqueVisitors30Days = database.prepare("SELECT COUNT(DISTINCT ip) AS count FROM visitor_entries").get().count;
    const uniqueVisitorsToday = database.prepare("SELECT COUNT(DISTINCT ip) AS count FROM visitor_entries WHERE visited_at >= ?").get(new Date(new Date(applicationDate() + "T00:00:00+03:00").getTime()).toISOString()).count;
    const visitsToday = database.prepare("SELECT visits FROM visitor_daily_counts WHERE day = ?").get(applicationDate())?.visits || 0;
    const visitsAll = database.prepare("SELECT COALESCE(SUM(visits), 0) AS total FROM visitor_daily_counts").get().total;

    const totalUsers = database.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const verifiedUsers = database.prepare("SELECT COUNT(*) AS count FROM users WHERE email_verified = 1").get().count;
    const totalProgress = database.prepare("SELECT COUNT(*) AS count FROM user_progress WHERE completed = 1").get().count;
    const clips = catalog();
    // Include empty days so that the chart always covers the same seven calendar days in Turkey.
    const registrations = database.prepare(`
      WITH RECURSIVE days(day) AS (
        SELECT date('now', '+3 hours', '-6 days')
        UNION ALL SELECT date(day, '+1 day') FROM days WHERE day < date('now', '+3 hours')
      ), counts AS (
        SELECT date(created_at, '+3 hours') AS day, COUNT(*) AS count
        FROM users WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+3 hours', 'start of day', '-6 days', '-3 hours')
        GROUP BY day
      )
      SELECT days.day, COALESCE(counts.count, 0) AS count
      FROM days LEFT JOIN counts USING(day) ORDER BY days.day
    `).all();
    const recentUsers = database.prepare(
      "SELECT id, name, email, level, plan, email_verified, created_at FROM users ORDER BY created_at DESC LIMIT 8"
    ).all();

    return send(res, 200, {
      uniqueVisitorsToday,
      uniqueVisitors30Days,
      visitsToday,
      visitsAll,
      totalUsers,
      registrations,
      funnel: funnelReport(),
      verifiedUsers,
      totalProgress,
      clipCount: clips.length,
      clips,
      recentUsers
    });
  }

  // Kayıtların 30 günlük tamamını, IP başına bir saatlik aralıklarla sayfala.
  if (req.method === "GET" && url.pathname === "/api/admin/visitors") {
    const user = currentUser(req);
    if (!isAdmin(user)) return send(res, 403, { error: "Yetkisiz erişim." });
    const pageValue = url.searchParams.get("page") || "1";
    if (!/^[1-9]\d{0,6}$/.test(pageValue)) return send(res, 400, { error: "Geçersiz sayfa." });
    const page = Number(pageValue);
    const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
    const previous = new Map();
    const grouped = [];
    for (const entry of database.prepare("SELECT ip, visited_at FROM visitor_entries WHERE visited_at > ? ORDER BY visited_at ASC, id ASC").iterate(cutoff)) {
      const time = Date.parse(entry.visited_at);
      if (!previous.has(entry.ip) || time - previous.get(entry.ip) >= 3600_000) {
        previous.set(entry.ip, time);
        grouped.push(entry);
      }
    }
    grouped.reverse();
    const pages = Math.max(1, Math.ceil(grouped.length / 20));
    const currentPage = Math.min(page, pages);
    return send(res, 200, { page: currentPage, pages, total: grouped.length, visits: grouped.slice((currentPage - 1) * 20, currentPage * 20) });
  }

  if (req.method === "GET" && url.pathname === "/api/admin/traffic") {
    if (!isAdmin(currentUser(req))) return send(res, 403, { error: "Yetkisiz erişim." });
    const rawPage = url.searchParams.get("page") || "1";
    if (!/^[1-9]\d{0,6}$/.test(rawPage)) return send(res, 400, { error: "Geçersiz sayfa." });
    const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
    database.prepare("DELETE FROM traffic_entries WHERE visited_at <= ?").run(cutoff);
    const hour = new Date(Date.now() - 3600_000).toISOString();
    const total = database.prepare("SELECT COUNT(DISTINCT ip) AS count FROM traffic_entries WHERE visited_at > ?").get(cutoff).count;
    const pages = Math.max(1, Math.ceil(total / 20));
    const page = Math.min(Number(rawPage), pages);
    const rows = database.prepare(`
      SELECT ip, COUNT(*) AS requests, MAX(visited_at) AS last_seen,
        SUM(CASE WHEN visited_at >= ? THEN 1 ELSE 0 END) AS last_hour,
        SUM(CASE WHEN visited_at >= ? AND status = 404 THEN 1 ELSE 0 END) AS missing_hour
      FROM traffic_entries WHERE visited_at > ? GROUP BY ip
      ORDER BY last_seen DESC, ip ASC LIMIT 20 OFFSET ?
    `).all(hour, hour, cutoff, (page - 1) * 20);
    const recent = database.prepare("SELECT path, method, status, duration_ms, user_agent, visited_at FROM traffic_entries WHERE ip = ? AND visited_at > ? ORDER BY visited_at DESC, id DESC LIMIT 10");
    return send(res, 200, { page, pages, total, ips: rows.map(row => ({
      ...row,
      reason: row.last_hour >= 60 ? "Son bir saatte en az 60 istek" : row.missing_hour >= 20 ? "Son bir saatte en az 20 bulunamayan adres" : null,
      recent: recent.all(row.ip, cutoff)
    })) });
  }

  // ── GET /api/dictionary/:word ─────────────────────────────────────────────
  if (req.method === "GET" && url.pathname.startsWith("/api/dictionary/")) {
    const word = decodeURIComponent(url.pathname.slice("/api/dictionary/".length));
    const result = await lookupWord(word);
    if (!result) return send(res, 400, { error: "Kelime belirtilmedi." });
    return send(res, 200, result);
  }

  if (req.method === "GET" && url.pathname === "/api/billing-profile") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const profile = database.prepare("SELECT phone, identity_number, address, city, zip_code, country FROM user_billing_profiles WHERE user_id = ?").get(user.id);
    return send(res, 200, { profile: profile ? { phone: profile.phone, identityNumber: profile.identity_number, address: profile.address, city: profile.city, zipCode: profile.zip_code, country: profile.country } : null });
  }

  if (req.method === "POST" && url.pathname === "/api/billing-profile") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const body = await readBody(req);
    const phone = String(body.phone || "").trim();
    const identityNumber = String(body.identityNumber || "").replace(/\D/g, "");
    const address = String(body.address || "").trim();
    const city = String(body.city || "").trim();
    const zipCode = String(body.zipCode || "").trim();
    if (!/^\+?90\d{10}$/.test(phone.replace(/[\s()-]/g, "")) || identityNumber.length !== 11 || address.length < 10 || city.length < 2) return send(res, 400, { error: "Telefon, T.C. kimlik no, açık adres ve şehir gerekli." });
    database.prepare(`INSERT INTO user_billing_profiles (user_id, phone, identity_number, address, city, zip_code, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone, identity_number=excluded.identity_number, address=excluded.address, city=excluded.city, zip_code=excluded.zip_code, updated_at=excluded.updated_at`)
      .run(user.id, phone, identityNumber, address, city, zipCode, now());
    return send(res, 200, { success: true });
  }

  // ── GET /api/subscription/plans ───────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/subscription/plans") {
    return send(res, 200, {
      plans: [
        {
          id: "free",
          name: "Ücretsiz",
          price: "0₺",
          limits: paymentsEnabled ? planEntitlements.free : { dailyDistinctClips: null, savedItems: null, reviewItems: null },
          features: paymentsEnabled ? ["Günde 2 klip çalışma hakkı", "Temel ipucu desteği"] : ["Tüm kliplere erişim", "İlerleme ve seri takibi", "Kelime tekrarı ve kaydedilenler"],
          isCurrent: true
        },
        {
          id: "pro_monthly",
          name: "Pro Aylık",
          price: "99₺ / ay",
          limits: { dailyDistinctClips: null, savedItems: null, reviewItems: null },
          trialDays: stripeTrialDays,
          features: ["Sınırsız klip & dizi sahnesi", "Gelişmiş AI ses dalgası & yavaşlatma", "Kişisel kelime bankası & SRS tekrarı", "Öncelikli yeni bölüm bildirimleri"],
          badge: "Popüler"
        },
        {
          id: "pro_yearly",
          name: "Pro Yıllık",
          price: "799₺ / yıl",
          trialDays: stripeTrialDays,
          discount: "%33 Tasarruf",
          features: ["Tüm Pro özellikleri", "2 ay ücretsiz", "İleri CEFR C1/C2 özel klipleri"]
        }
      ].filter((plan) => paymentsEnabled || plan.id === "free")
    });
  }

  // ── GET /api/subscription ─────────────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/subscription") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    const subscription = database.prepare(`
      SELECT plan, status, trial_ends_at, current_period_end, cancel_at_period_end
      FROM user_subscriptions WHERE user_id = ?
    `).get(user.id);
    return send(res, 200, {
      subscription: subscription ? {
        plan: subscription.plan,
        status: subscription.status,
        trialEndsAt: subscription.trial_ends_at,
        currentPeriodEnd: subscription.current_period_end,
        cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end)
      } : { plan: "free", status: "inactive", trialEndsAt: null, currentPeriodEnd: null, cancelAtPeriodEnd: false }
    });
  }

  // ── POST /api/subscription/create-checkout-session ────────────────────────
  if (req.method === "POST" && url.pathname === "/api/subscription/create-checkout-session") {
    if (!paymentsEnabled) return send(res, 503, { error: "Ödeme sistemi şu anda kullanılamıyor." });
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`checkout:${user.id}:${ip}`, 10, 60_000)) {
      return send(res, 429, { error: "Çok fazla ödeme isteği. Lütfen biraz bekleyiniz." });
    }
    const body = await readBody(req);
    const plan = String(body.plan || "");
    if (!allowedCheckoutPlans.has(plan)) {
      return send(res, 400, { error: "Geçersiz ödeme planı." });
    }
    if (paymentProvider === "iyzico") {
      const profile = database.prepare("SELECT * FROM user_billing_profiles WHERE user_id = ?").get(user.id);
      const planReferenceCode = plan === "pro_yearly" ? process.env.IYZICO_PLAN_PRO_YEARLY : process.env.IYZICO_PLAN_PRO_MONTHLY;
      if (!profile) return send(res, 409, { error: "Ödemeye devam etmek için fatura profilini doldurmalısın.", requiresBillingProfile: true });
      if (!planReferenceCode) return send(res, 503, { error: "iyzico planları henüz yapılandırılmamış." });
      const nameParts = user.name.trim().split(/\s+/);
      const customer = {
        name: nameParts[0] || user.name,
        surname: nameParts.slice(1).join(" ") || "-",
        email: user.email,
        gsmNumber: profile.phone,
        identityNumber: profile.identity_number,
        billingAddress: { address: profile.address, zipCode: profile.zip_code, contactName: user.name, city: profile.city, country: profile.country },
        shippingAddress: { address: profile.address, zipCode: profile.zip_code, contactName: user.name, city: profile.city, country: profile.country }
      };
      try {
        const checkout = await iyzicoRequest("/v2/subscription/checkoutform/initialize", {
          locale: "tr", callbackUrl: `${appUrl}/settings/account?payment=iyzico`, pricingPlanReferenceCode: planReferenceCode,
          subscriptionInitialStatus: "ACTIVE", conversationId: user.id, customer
        });
        const htmlContent = checkout.checkoutFormContent || checkout.htmlContent || checkout.data?.checkoutFormContent || checkout.data?.htmlContent;
        if (!htmlContent) return send(res, 502, { error: "iyzico ödeme formu yanıtı eksik." });
        return send(res, 200, { provider: "iyzico", htmlContent });
      } catch (error) {
        return send(res, 502, { error: error.message || "iyzico bağlantı hatası." });
      }
    }
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const priceId = plan === "pro_yearly"
      ? process.env.STRIPE_PRICE_PRO_YEARLY
      : process.env.STRIPE_PRICE_PRO_MONTHLY;
    const previousSubscription = database.prepare("SELECT trial_ends_at FROM user_subscriptions WHERE user_id = ?").get(user.id);
    const trialDays = !previousSubscription?.trial_ends_at ? stripeTrialDays : 0;

    if (!stripeKey || !priceId) {
      return send(res, 503, {
        error: "Ödeme sistemi henüz yapılandırılmamış. Lütfen daha sonra tekrar deneyin."
      });
    }

    try {
      const params = new URLSearchParams({
        "success_url": `${appUrl}/profil?payment=success`,
        "cancel_url": `${appUrl}/profil?payment=cancelled`,
        "payment_method_types[0]": "card",
        "mode": "subscription",
        "customer_email": user.email,
        "client_reference_id": user.id,
        "metadata[user_id]": user.id,
        "metadata[plan]": plan,
        "subscription_data[metadata][user_id]": user.id,
        "subscription_data[metadata][plan]": plan,
        "line_items[0][price]": priceId,
        "line_items[0][quantity]": "1"
      });
      if (trialDays > 0) {
        params.set("subscription_data[trial_period_days]", String(trialDays));
        params.set("payment_method_collection", "always");
      }

      const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${stripeKey}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: params.toString()
      });

      const session = await stripeRes.json();
      if (!stripeRes.ok) {
        return send(res, 400, { error: session.error?.message || "Stripe oturumu oluşturulamadı." });
      }
      return send(res, 200, { url: session.url, simulated: false, trialDays });
    } catch (e) {
      return send(res, 500, { error: "Stripe bağlantı hatası: " + e.message });
    }
  }

  // ── POST /api/subscription/webhook ────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/subscription/webhook") {
    const rawBody = await readRawBody(req);
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "";
    if (!validStripeSignature(rawBody, req.headers["stripe-signature"], webhookSecret)) {
      return send(res, 400, { error: "Geçersiz Stripe webhook imzası." });
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return send(res, 400, { error: "Geçersiz Stripe webhook gövdesi." });
    }
    const eventId = String(event.id || createHash("sha256").update(rawBody).digest("hex"));
    const eventType = String(event.type || "unknown");
    const logged = database.prepare("INSERT OR IGNORE INTO stripe_webhook_events (event_id, event_type, received_at) VALUES (?, ?, ?)")
      .run(eventId, eventType, now());
    if (!logged.changes) return send(res, 200, { received: true, duplicate: true });

    const toIso = (value) => Number.isFinite(Number(value)) && Number(value) > 0
      ? new Date(Number(value) * 1000).toISOString()
      : null;
    const upsertSubscription = ({ userId, plan, status, customerId = null, subscriptionId = null, trialEndsAt = null, periodEndsAt = null, cancelAtPeriodEnd = false }) => {
      if (!userId || !allowedCheckoutPlans.has(plan)) return false;
      const paidAccess = status === "active" || status === "trialing";
      const timestamp = now();
      database.prepare(`
        INSERT INTO user_subscriptions (
          user_id, stripe_customer_id, stripe_subscription_id, plan, status,
          trial_ends_at, current_period_end, cancel_at_period_end, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          stripe_customer_id = COALESCE(excluded.stripe_customer_id, user_subscriptions.stripe_customer_id),
          stripe_subscription_id = COALESCE(excluded.stripe_subscription_id, user_subscriptions.stripe_subscription_id),
          plan = excluded.plan, status = excluded.status,
          trial_ends_at = COALESCE(excluded.trial_ends_at, user_subscriptions.trial_ends_at),
          current_period_end = excluded.current_period_end,
          cancel_at_period_end = excluded.cancel_at_period_end,
          updated_at = excluded.updated_at
      `).run(userId, customerId, subscriptionId, plan, status, trialEndsAt, periodEndsAt, cancelAtPeriodEnd ? 1 : 0, timestamp, timestamp);
      database.prepare("UPDATE users SET plan = ? WHERE id = ?").run(paidAccess ? "pro" : "free", userId);
      return true;
    };

    const object = event.data?.object || {};
    if (eventType === "checkout.session.completed") {
      const userId = String(object.metadata?.user_id || object.client_reference_id || "");
      const plan = String(object.metadata?.plan || "");
      const status = object.payment_status === "paid" ? "active" : "trialing";
      upsertSubscription({
        userId, plan, status,
        customerId: typeof object.customer === "string" ? object.customer : null,
        subscriptionId: typeof object.subscription === "string" ? object.subscription : null
      });
    }
    if (["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(eventType)) {
      const userId = String(object.metadata?.user_id || "");
      const plan = String(object.metadata?.plan || "");
      const status = eventType === "customer.subscription.deleted" ? "canceled" : String(object.status || "incomplete");
      upsertSubscription({
        userId, plan, status,
        customerId: typeof object.customer === "string" ? object.customer : null,
        subscriptionId: typeof object.id === "string" ? object.id : null,
        trialEndsAt: toIso(object.trial_end),
        periodEndsAt: toIso(object.current_period_end),
        cancelAtPeriodEnd: Boolean(object.cancel_at_period_end)
      });
    }
    return send(res, 200, { received: true });
  }

  // ── POST /api/profile/update ──────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/profile/update") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`profile-update:${user.id}:${ip}`, 20, 60_000)) {
      return send(res, 429, { error: "Çok fazla profil isteği. Lütfen biraz bekleyiniz." });
    }
    const body = await readBody(req);
    const name = String(body.name || "").trim();
    const email = String(body.email || user.email).trim().toLowerCase();
    if (!name) return send(res, 400, { error: "İsim boş bırakılamaz." });
    if (name.length > 80) return send(res, 400, { error: "İsim 80 karakterden uzun olamaz." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return send(res, 400, { error: "Geçerli bir e-posta adresi gerekli." });
    }
    const sameEmail = findUserByEmail(email);
    if (sameEmail && sameEmail.id !== user.id) return send(res, 409, { error: "Bu e-posta zaten kullanılıyor." });
    const sameName = findUserByName(name);
    if (sameName && sameName.id !== user.id) {
      return send(res, 409, { error: "Bu kullanıcı adı zaten kullanılıyor." });
    }
    const avatarColors = new Set(["violet", "ocean", "sunset", "mint", "rose", "slate"]);
    const avatarStyles = new Set(["lorelei", "adventurer", "bottts", "fun-emoji", "notionists", "pixel-art"]);
    const avatarColor = String(body.avatarColor || user.avatar_color || "violet");
    if (!avatarColors.has(avatarColor)) {
      return send(res, 400, { error: "Geçersiz avatar rengi." });
    }
    const avatarStyle = String(body.avatarStyle || user.avatar_style || "lorelei");
    const avatarSeed = String(body.avatarSeed || user.avatar_seed || name).trim();
    if (!avatarStyles.has(avatarStyle) || !avatarSeed || avatarSeed.length > 64) {
      return send(res, 400, { error: "Geçersiz avatar ayarı." });
    }

    const displayName = String(body.displayName || user.display_name || name).trim();
    if (!displayName || displayName.length > 80) return send(res, 400, { error: "Ad 1-80 karakter arasında olmalı." });
    const emailChanged = email !== user.email;
    if (emailChanged) {
      database.prepare("DELETE FROM email_verifications WHERE user_id = ?").run(user.id);
      database.prepare("DELETE FROM password_resets WHERE user_id = ?").run(user.id);
    }
    database.prepare("UPDATE users SET name = ?, email = ?, display_name = ?, avatar_color = ?, avatar_style = ?, avatar_seed = ?, email_verified = ?, verified_at = ? WHERE id = ?")
      .run(name, email, displayName, avatarColor, avatarStyle, avatarSeed, emailChanged ? 0 : user.email_verified, emailChanged ? null : user.verified_at, user.id);
    if (emailChanged) {
      const verifyToken = makeToken();
      database.prepare("INSERT INTO email_verifications (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
        .run(tokenHash(verifyToken), user.id, hourExpiry(), now());
      await sendEmail({ to: email, subject: "subscript. — E-posta adresini doğrula", html: `<p>Merhaba ${escapeHtml(displayName)},</p><p>Yeni e-posta adresini doğrula: <a href="${appUrl}/api/auth/verify-email?token=${verifyToken}">Doğrula</a></p>` });
    }
    const updated = database.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
    return send(res, 200, { success: true, user: publicUser(updated) });
  }

  // ── POST /api/profile/password ────────────────────────────────────────────
  if (req.method === "POST" && url.pathname === "/api/profile/password") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Giriş yapmalısın." });
    if (!checkRateLimit(`profile-password:${user.id}:${ip}`, 5, 60_000)) {
      return send(res, 429, { error: "Çok fazla şifre değiştirme isteği. Lütfen biraz bekleyiniz." });
    }
    const body = await readBody(req);
    const currentPass = String(body.currentPassword || "");
    const newPass = String(body.newPassword || "");

    if (newPass.length < 8 || newPass.length > 128) {
      return send(res, 400, { error: "Yeni şifre 8-128 karakter arasında olmalıdır." });
    }

    const fullUser = database.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id);
    if (!validPassword(currentPass, fullUser.password_hash)) {
      return send(res, 400, { error: "Mevcut şifreniz hatalı." });
    }

    database.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(newPass), user.id);
    database.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    const sessionToken = createSession(user.id);
    return send(
      res,
      200,
      { success: true, message: "Şifreniz başarıyla güncellendi." },
      authCookieHeader(sessionToken)
    );
  }

  // ── POST /api/admin/transcribe ────────────────────────────────────────────
  if (req.method === "POST" && (path === "/api/admin/transcribe" || url.pathname === "/api/admin/transcribe")) {
    const user = currentUser(req);
    if (!isAdmin(user)) {
      return send(res, 403, {
        error: `Yalnızca admin (${adminEmail}) yetkisiyle video işlenebilir. Lütfen bu e-posta ile giriş yapınız.`
      });
    }
    if (!checkRateLimit(`transcribe:${user.id}:${ip}`, 5, 60 * 60_000)) {
      return send(res, 429, { error: "Saatlik transkripsiyon sınırına ulaştınız." });
    }
    const body = await readBody(req);
    const urlParam = String(body.url || "").trim();
    const title = String(body.title || "").trim();
    const level = String(body.level || "B1").toUpperCase();

    let videoUrl;
    try {
      videoUrl = new URL(urlParam);
    } catch {
      videoUrl = null;
    }
    const validYouTubeHost = videoUrl
      && (videoUrl.hostname === "youtube.com" || videoUrl.hostname.endsWith(".youtube.com") || videoUrl.hostname === "youtu.be");
    if (!validYouTubeHost || urlParam.length > 2048) {
      return send(res, 400, { error: "Geçerli bir YouTube video bağlantısı giriniz." });
    }
    if (!title || title.length > 120) {
      return send(res, 400, { error: "Klip başlığı gereklidir." });
    }
    if (!allowedLevels.has(level)) return send(res, 400, { error: "Geçersiz seviye." });
    if ([...activeJobs.values()].some((active) => active.status === "processing")) {
      return send(res, 409, { error: "Başka bir klip işleniyor. Tamamlanmasını bekleyin." });
    }

    const jobId = randomBytes(8).toString("hex");
    const job = { id: jobId, status: "processing", stage: "queued", percent: 0, logs: [], title, url: urlParam, level, createdAt: now(), updatedAt: now() };
    activeJobs.set(jobId, job);

    // Arka planda Python transcribe.py motorunu başlat
    const pythonCmd = process.env.PYTHON || "python";
    const py = spawn(pythonCmd, ["-u", "scripts/transcribe.py", "--url", urlParam, "--title", title, "--model", process.env.WHISPER_MODEL || "base.en"], {
      cwd: root
    });

    const addLog = (line) => {
      const text = line.trim();
      if (text) job.logs.push(text.slice(0, 1000));
      if (job.logs.length > 80) job.logs.shift();
      job.updatedAt = now();
    };
    createInterface({ input: py.stdout }).on("line", (line) => {
      if (!line.startsWith("SUBSCRIPT_PROGRESS ")) return addLog(line);
      try {
        const update = JSON.parse(line.slice("SUBSCRIPT_PROGRESS ".length));
        if (!["downloading", "loading_model", "transcribing", "building", "saving", "completed"].includes(update.stage)) return;
        job.stage = update.stage;
        job.percent = Math.max(0, Math.min(100, Number(update.percent) || 0));
        job.updatedAt = now();
      } catch { addLog(line); }
    });
    createInterface({ input: py.stderr }).on("line", (line) => {
      if (line && !line.toLowerCase().includes("warning")) addLog(line);
    });

    py.on("error", (error) => {
      job.status = "failed";
      job.error = error.code === "ENOENT"
        ? "Transkripsiyon motoru sunucuda bulunamadı. Python kurulumu gerekli."
        : "Transkripsiyon motoru başlatılamadı.";
      addLog(job.error);
    });
    py.on("close", (code) => {
      if (job.status === "failed") return;
      if (code === 0) {
        job.status = "completed";
        job.stage = "completed";
        job.percent = 100;
        job.updatedAt = now();
        // Eklenen klibin seviyesini güncelle
        try {
          const clips = catalog();
          const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          const item = clips.find((c) => c.id === slug);
          if (item) {
            item.level = level;
            writeAtomic(join(contentDir, "clips.json"), JSON.stringify(clips, null, 2) + "\n");
          }
        } catch {}
      } else {
        job.status = "failed";
        job.error = `Transkripsiyon tamamlanamadı (hata kodu: ${code}). İşlem günlüğünü kontrol edin.`;
        job.updatedAt = now();
      }
    });

    return send(res, 202, { jobId, status: "processing", message: "Yapay zeka transkripsiyonu başlatıldı." });
  }

  // ── GET /api/admin/jobs/:jobId ────────────────────────────────────────────
  if (req.method === "GET" && (path.startsWith("/api/admin/jobs/") || url.pathname.startsWith("/api/admin/jobs/"))) {
    const user = currentUser(req);
    if (!isAdmin(user)) {
      return send(res, 403, { error: "Yetkisiz erişim." });
    }
    const jobId = (path.startsWith("/api/admin/jobs/") ? path : url.pathname).slice("/api/admin/jobs/".length);
    const job = activeJobs.get(jobId);
    if (!job) return send(res, 404, { error: "İşlem bulunamadı." });
    return send(res, 200, job);
  }

  // ── GET /api/config/auth ──────────────────────────────────────────────────
  if (req.method === "GET" && url.pathname === "/api/config/auth") {
    return send(res, 200, {
      googleClientId: process.env.GOOGLE_CLIENT_ID || ""
    });
  }

  // ── POST /api/auth/google ─────────────────────────────────────────────────
  if (req.method === "POST" && ["/api/auth/google", "/api/auth/google/redirect"].includes(url.pathname)) {
    const isRedirect = url.pathname.endsWith("/redirect");
    if (!checkRateLimit(`oauth-google:${ip}`, 10, 60_000)) {
      return send(res, 429, { error: "Çok fazla OAuth isteği. Lütfen biraz bekleyiniz." });
    }
    let body;
    if (isRedirect) {
      const raw = await readRawBody(req);
      const fields = new URLSearchParams(raw.toString());
      const csrfCookie = (req.headers.cookie || "").match(/(?:^|;\s*)g_csrf_token=([^;]+)/)?.[1];
      const csrfBody = fields.get("g_csrf_token");
      if (!csrfCookie || !csrfBody || csrfCookie !== csrfBody) return send(res, 403, { error: "Google doğrulama isteği geçersiz." });
      body = Object.fromEntries(fields);
    } else {
      body = await readBody(req);
    }
    const credential = String(body.credential || "").trim();

    if (!credential) {
      return send(res, 400, { error: "Google doğrulama belirteci eksik." });
    }

    let email = "";
    let name = "Google Kullanıcısı";

    // 1. Google tokeninfo API doğrulaması
    try {
      const verifyRes = await fetch(`${googleTokenInfoUrl}?id_token=${encodeURIComponent(credential)}`, {
        signal: AbortSignal.timeout(4000)
      });
      if (verifyRes.ok) {
        const payload = await verifyRes.json();
        const configuredAudience = process.env.GOOGLE_CLIENT_ID || "";
        const validIssuer = ["accounts.google.com", "https://accounts.google.com"].includes(payload.iss);
        if (configuredAudience && payload.aud === configuredAudience && payload.email_verified === "true" && validIssuer) {
          email = String(payload.email || "").toLowerCase().trim();
          name = String(payload.name || payload.given_name || name).trim();
        }
      }
    } catch (e) {
      console.warn("[google-auth] tokeninfo sorgu hatası:", e.message);
    }

    if (!email) {
      return send(res, 401, { error: "Google kimliği doğrulanamadı." });
    }

    let user = findUserByEmail(email);
    if (!user) {
      const id = randomBytes(12).toString("hex");
      const dummyPass = randomBytes(16).toString("hex");
      database.prepare(`
        INSERT INTO users (id, name, email, password_hash, level, email_verified, verified_at, created_at, signup_source)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
      `).run(id, name, email, hashPassword(dummyPass), null, now(), now(), normalizeSource(isRedirect ? body.state : body.source));
      user = database.prepare("SELECT * FROM users WHERE id = ?").get(id);
    } else if (!user.email_verified) {
      // Google e-postanın sahibini doğruladı; kaydı başlatanın şifresi artık geçmemeli.
      database.prepare("UPDATE users SET email_verified = 1, verified_at = ?, password_hash = ? WHERE id = ?")
        .run(now(), hashPassword(randomBytes(16).toString("hex")), user.id);
      database.prepare("DELETE FROM email_codes WHERE user_id = ?").run(user.id);
      user = findUserByEmail(email);
    }

    const sessionToken = createSession(user.id);
    if (isRedirect) {
      res.writeHead(303, { Location: "/ogren", ...authCookieHeader(sessionToken) });
      return res.end();
    }
    return send(res, 200, { user: publicUser(user) }, authCookieHeader(sessionToken));
  }

  return send(res, 404, { error: "API endpoint bulunamadı." });
}

// ─── Statik Dosya Sunucu & Rota Koruması ──────────────────────────────────────
const gzipCache = new Map();
function sendFile(req, res, file, type, headers = {}) {
  let body = readFileSync(file);
  const compressible = /^(text\/|application\/(json|xml)|image\/svg)/.test(type);
  const responseHeaders = { "Content-Type": /^(audio|font|image\/(?!svg))/.test(type) ? type : `${type}; charset=utf-8`, "Cache-Control": "no-cache", ...headers };
  if (compressible) {
    responseHeaders.Vary = "Accept-Encoding";
    if (/\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
      const modified = statSync(file).mtimeMs;
      let cached = gzipCache.get(file);
      if (cached?.modified !== modified) {
        cached = { modified, body: gzipSync(body) };
        gzipCache.set(file, cached);
      }
      body = cached.body;
      responseHeaders["Content-Encoding"] = "gzip";
    }
  }
  res.writeHead(200, responseHeaders);
  return res.end(body);
}

function staticFile(req, res, url) {
  const pathname = url.pathname;
  const ext = extname(pathname);

  // Hassas dosyaların ve veritabanının doğrudan indirilmesini engelle
  const blocked = [".env", ".sqlite", ".db", ".py", "users.json"];
  if (blocked.some((b) => pathname.toLowerCase().includes(b))) {
    return send(res, 403, { error: "Forbidden" });
  }

  // Statik dosya varlıkları (.js, .css, .json, .png, .jpg, .svg, .ico, fontlar vb.)
  if (ext && ext !== ".html") {
    const file = resolve(publicDir, "." + normalize(pathname));
    if (relative(publicDir, file).startsWith("..")) return send(res, 403, { error: "Forbidden" });
    if (!existsSync(file)) return send(res, 404, { error: "Dosya bulunamadı." });

    const types = {
      ".js":    "text/javascript",
      ".css":   "text/css",
      ".json":  "application/json",
      ".svg":   "image/svg+xml",
      ".png":   "image/png",
      ".jpg":   "image/jpeg",
      ".jpeg":  "image/jpeg",
      ".ico":   "image/x-icon",
      ".woff":  "font/woff",
      ".webp": "image/webp",
      ".mp3": "audio/mpeg",
      ".woff2": "font/woff2",
      ".txt": "text/plain",
      ".xml": "application/xml"
    };
    const type = types[ext] || "application/octet-stream";
    // Sürümsüz betik ve stiller her açılışta yenilenir; görsel ve sesler bir gün saklanır.
    const maxAge = url.searchParams.has("v") ? 604800 : /^(image|audio|font)/.test(type) ? 86400 : 0;
    return sendFile(req, res, file, type, maxAge ? { "Cache-Control": `public, max-age=${maxAge}` } : {});
  }

  // ── Sayfa Rotaları (HTML) & Authentication / Authorization ─────────────────
  // 1. Ana sayfa ("/") - Misafir ve oturum açmış tüm kullanıcılar için landing page
  if (pathname === "/" || pathname === "/landing.html") {
    const file = resolve(publicDir, "./landing.html");
    return sendFile(req, res, file, "text/html");
  }

  if (pathname === "/privacy" || pathname === "/privacy.html") {
    return sendFile(req, res, resolve(publicDir, "./privacy.html"), "text/html");
  }

  if (pathname === "/terms" || pathname === "/terms.html") {
    return sendFile(req, res, resolve(publicDir, "./terms.html"), "text/html");
  }

  if (pathname === "/reset-password") {
    return sendFile(req, res, resolve(publicDir, "./reset-password.html"), "text/html", { "Referrer-Policy": "no-referrer" });
  }

  // 2. Korumalı Sayfa Rotaları (/ogren, /ayarlar, /settings, /profil, /admin, /index.html vb.)
  const user = currentUser(req);
  if (user && pathname === "/dene") {
    res.writeHead(302, { Location: "/ogren" });
    return res.end();
  }
  if (!user && pathname !== "/dene") {
    res.writeHead(302, { Location: "/" });
    return res.end();
  }

  // 3. Admin Paneli Authorization Kontrolü
  if (pathname === "/admin" || pathname === "/admin.html") {
    if (!isAdmin(user)) {
      res.writeHead(302, { Location: "/ogren" });
      return res.end();
    }
    if (pathname === "/admin.html") {
      const adminFile = resolve(publicDir, "./admin.html");
      return sendFile(req, res, adminFile, "text/html");
    }
  }

  // Oturum açmış ve yetkili kullanıcılar için ana uygulama arayüzü sunulur
  const file = resolve(publicDir, "./index.html");
  return sendFile(req, res, file, "text/html");
}

// ─── HTTP Sunucusu ────────────────────────────────────────────────────────────
createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const startedAt = Date.now();
  const trafficIp = getClientIp(req).replace(/^::ffff:/, "");
  if (isIP(trafficIp) && url.pathname !== "/healthz" && !url.pathname.startsWith("/api/admin/")) {
    const safePaths = new Set(["/", "/dene", "/ogren", "/profil", "/privacy", "/terms", "/settings/account", "/settings/profile", "/settings/courses", "/settings/appearance"]);
    const safePath = safePaths.has(url.pathname) ? url.pathname : url.pathname.startsWith("/api/") ? "/api/diğer" : "/diğer";
    const method = String(req.method || "").replace(/[^A-Z]/g, "").slice(0, 10);
    const agent = String(req.headers["user-agent"] || "").replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 256);
    res.on("finish", () => {
      try {
        database.prepare("INSERT INTO traffic_entries (ip, visited_at, method, path, status, duration_ms, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(trafficIp, now(), method, safePath, res.statusCode, Date.now() - startedAt, agent);
      } catch (error) {
        console.error("Trafik kaydı yapılamadı:", error.message);
      }
    });
  }
  const requestId = randomBytes(8).toString("hex");
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  try {
    if (["GET", "HEAD"].includes(req.method) && url.pathname === "/healthz") {
      database.prepare("SELECT 1").get();
      return send(res, 200, { status: "ok" });
    }
    const pageEntry = req.method === "GET" && ["/", "/dene", "/ogren", "/profil"].includes(url.pathname);
    if (pageEntry) {
      const rawIp = getClientIp(req).replace(/^::ffff:/, "");
      if (isIP(rawIp)) {
        try {
          database.exec("BEGIN");
          database.prepare("INSERT INTO visitor_entries (ip, visited_at) VALUES (?, ?)").run(rawIp, now());
          database.prepare("INSERT INTO visitor_daily_counts (day, visits) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET visits = visits + 1").run(applicationDate());
          database.exec("COMMIT");
        } catch (error) {
          try { database.exec("ROLLBACK"); } catch {}
          console.error("Ziyaret kaydı yapılamadı:", error.message);
        }
      }
    }
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else staticFile(req, res, url);
  } catch (error) {
    console.error(`[${requestId}] ${req.method} ${url.pathname}`, error);
    if (error instanceof InvalidJsonError) {
      return send(res, 400, { error: "Geçersiz JSON gövdesi." });
    }
    if (error instanceof RequestTooLargeError) {
      return send(res, 413, { error: "İstek gövdesi çok büyük." });
    }
    send(res, 500, { error: "Sunucu hatası." });
  }
}).listen(port, () => console.log(`subscript API: http://localhost:${port}`));
