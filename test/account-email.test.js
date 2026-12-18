import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

test("SMTP üzerinden kodla hesap verisi indirme ve hesap silme", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "subscript-email-test-"));
  const messages = [];
  const smtp = createServer((socket) => {
    let buffer = "";
    let inData = false;
    let message = "";
    socket.setEncoding("utf8");
    socket.write("220 test SMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === ".") { messages.push(message); inData = false; socket.write("250 accepted\r\n"); }
          else message += line + "\n";
        } else if (line.startsWith("EHLO")) socket.write("250 test\r\n");
        else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:")) socket.write("250 ok\r\n");
        else if (line === "DATA") { message = ""; inData = true; socket.write("354 send data\r\n"); }
        else if (line === "QUIT") socket.end("221 bye\r\n");
      }
    });
  });
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const dbFile = join(dir, "test.sqlite");
  const requestsFile = join(dir, "requests.json");
  const server = spawn(process.execPath, ["src/server.js"], { env: {
    ...process.env, NODE_ENV: "test", PORT: String(port), APP_URL: base, DATABASE_FILE: dbFile,
    MEDIA_REQUESTS_FILE: requestsFile, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.address().port), SMTP_USER: "", SMTP_PASS: ""
  }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
    await new Promise((resolve) => smtp.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Sunucu başlamadı")), 20000);
    server.stdout.on("data", (chunk) => { if (chunk.toString().includes("subscript API:")) { clearTimeout(timeout); resolve(); } });
    server.once("exit", () => { clearTimeout(timeout); reject(new Error("Sunucu kapandı")); });
  });
  async function request(path, body, cookie, method = "POST") {
    const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", Origin: base, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
    return { response, data: await response.json().catch(() => null) };
  }
  const name = "Eposta Testi";
  const email = "test@example.invalid";
  const registered = await request("/api/auth/register", { name, email, password: "temporary-password-123" });
  assert.equal(registered.response.status, 201);
  const codeFromMail = () => {
    const match = messages.at(-1)?.match(/<strong>(\d{6})<\/strong>/);
    assert.ok(match, "SMTP mesajında doğrulama kodu bulunmalı");
    return match[1];
  };
  const verified = await request("/api/auth/verify-code", { name, code: codeFromMail() });
  assert.equal(verified.response.status, 200);
  const cookie = verified.response.headers.get("set-cookie").split(";")[0];
  // Google hesabındaki gibi kullanıcının bilmediği bir parola özeti bırakılır.
  const db = new DatabaseSync(dbFile);
  db.exec("PRAGMA busy_timeout = 5000");
  db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run("invalid:00", email);
  db.close();
  const suggestion = await request("/api/profile/favorite-media", { media: "Test dizisi" }, cookie);
  assert.equal(suggestion.response.status, 200);
  const progress = await request("/api/progress", { clipId: "the-office", groupIndex: 0, completed: true, firstTry: true, attempts: 1 }, cookie);
  assert.equal(progress.response.status, 200);
  const exportMail = await request("/api/profile/action-code", { action: "export" }, cookie);
  assert.equal(exportMail.response.status, 200);
  assert.match(messages.at(-1), /veri dışa aktarma/);
  const exported = await request("/api/profile/export", { code: codeFromMail() }, cookie);
  assert.equal(exported.response.status, 200);
  assert.equal(exported.data.profile.email, email);
  assert.equal(exported.data.progress.length, 1);
  assert.equal(exported.data.progress[0].clip_id, "the-office");
  assert.equal(exported.data.progress[0].group_index, 0);
  assert.equal(exported.data.progress[0].completed, 1);
  assert.equal(exported.data.progress[0].first_try, 1);
  assert.equal(exported.data.progress[0].attempts, 1);
  const deleteMail = await request("/api/profile/action-code", { action: "delete" }, cookie);
  assert.equal(deleteMail.response.status, 200);
  assert.match(messages.at(-1), /hesap silme/);
  const deleted = await request("/api/profile", { code: codeFromMail() }, cookie, "DELETE");
  assert.equal(deleted.response.status, 204);
  const suggestions = JSON.parse(readFileSync(requestsFile, "utf8"));
  assert.equal(suggestions[0].media, "Test dizisi");
  assert.equal(suggestions[0].userId, null);
  assert.equal(suggestions[0].userEmail, null);
  const me = await fetch(base + "/api/me", { headers: { Cookie: cookie } });
  assert.equal(me.status, 401);
});
