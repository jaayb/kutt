const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

test("the auth upgrade requires TOTP and preserves existing passwords, API keys and link owners", { timeout: 30_000 }, async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kutt-auth-upgrade-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const env = {
    ...process.env, PORT: String(port), BETTER_AUTH_URL: origin,
    JWT_SECRET: "disposable-auth-migration-test", DEFAULT_DOMAIN: "short.example.com",
    DB_CLIENT: "better-sqlite3", DB_FILENAME: path.join(directory, "data.sqlite"),
    ...(process.env.KUTT_AUTH_UPGRADE_PG_PORT && {
      DB_CLIENT: "pg", DB_HOST: "127.0.0.1", DB_PORT: process.env.KUTT_AUTH_UPGRADE_PG_PORT,
      DB_NAME: "kutt_auth_upgrade_test", DB_USER: os.userInfo().username, DB_PASSWORD: "", DB_SSL: "false"
    }),
    DISALLOW_REGISTRATION: "true", DISALLOW_ANONYMOUS_LINKS: "false", REDIS_ENABLED: "false",
    ENABLE_RATE_LIMIT: "false", OIDC_ENABLED: "false", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: ""
  };

  execFileSync(process.execPath, ["-e", `
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    const db = require("./server/knex");
    const bcrypt = require("bcryptjs");
    const cfg = require("./knexfile");
    (async () => {
      for (const name of fs.readdirSync(cfg.migrations.directory).sort()) {
        if (name === "20261209050000_better_auth.js") break;
        await db.migrate.up({ ...cfg.migrations, name });
      }
      const hash = await bcrypt.hash("existing-password", 4);
      const [user] = await db("users").insert({
        email: "Legacy@example.com", password: hash, role: "ADMIN", verified: true, apikey: "fixture-existing-api-key"
      }, "*");
      await db("links").insert({
        user_id: user.id, address: "legacy", target: "https://example.org/existing", visit_count: 11,
        uuid: "8a318cb8-0f30-462d-9350-ff867049ce00"
      });
      await db.migrate.latest(cfg.migrations);
      const migrated = await db("users").where({ id: user.id }).first();
      assert.equal(migrated.password, hash);
      assert.equal(migrated.apikey, "fixture-existing-api-key");
      assert.equal(await db("links").where({user_id: user.id}).pluck("address").then(rows => rows[0]), "legacy");
    })().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.destroy());
  `], { env });

  const boot = `
    const net = require("node:net");
    const listen = net.Server.prototype.listen;
    net.Server.prototype.listen = function(port, callback) {
      return listen.call(this, port, "127.0.0.1", callback);
    };
    require("./server/server.js");
  `;
  const app = spawn(process.execPath, ["-e", boot], { env, stdio: "pipe" });
  t.after(async () => {
    if (app.exitCode !== null) return;
    await new Promise(resolve => { app.once("exit", resolve); app.kill(); });
  });
  let logs = "";
  app.stderr.on("data", chunk => { logs += chunk; });
  await new Promise((resolve, reject) => {
    app.once("exit", code => reject(new Error(`Kutt exited ${code}: ${logs}`)));
    app.stdout.on("data", output => { if (String(output).includes("Ready on")) resolve(); });
  });

  const invalidKey = await fetch(origin + "/api/v2/links", {
    method: "POST",
    headers: { "X-API-Key": "invalid", "Content-Type": "application/json" },
    body: JSON.stringify({ target: "https://example.org/anonymous" })
  });
  assert.equal(invalidKey.status, 401);

  const api = await fetch(origin + "/api/v2/links", { headers: { "X-API-Key": "fixture-existing-api-key" } });
  assert.equal(api.status, 200, logs);
  const slug = (await api.json()).data[0];
  assert.equal(slug.address, "legacy");
  assert.equal(slug.visit_count, 11);

  const { createOTP } = await import("@better-auth/utils/otp");
  const { base32 } = await import("@better-auth/utils/base32");
  const password = "existing-password";
  const email = "Legacy@example.com";
  const signIn = "/api/v2/auth/login";
  function request(route, { body, cookie, html } = {}) {
    return fetch(origin + route, {
      redirect: "manual", method: body ? "POST" : "GET",
      headers: {
        Accept: html ? "text/html" : "application/json",
        ...(cookie && { Cookie: cookie }),
        ...(body && { "Content-Type": "application/json", Origin: origin })
      },
      ...(body && { body: JSON.stringify(body) })
    });
  }
  function signedCookie(response, name) {
    return response.headers.getSetCookie().map(cookie => cookie.split(";")[0])
      .find(cookie => cookie.startsWith("kutt-auth." + name + "=") && !cookie.endsWith("="));
  }

  assert.equal((await request(signIn, { body: { email, password: "incorrect-password" } })).status, 401);
  const initial = await request(signIn, { body: { email, password } });
  assert.deepEqual(await initial.json(), { twoFactorRequired: true, setupRequired: true }, logs);
  const enrollment = signedCookie(initial, "session_token");
  assert(enrollment);
  assert.equal((await request("/api/v2/links", { cookie: enrollment })).status, 401);
  assert.equal((await request("/api/session/passkey/generate-register-options", { cookie: enrollment })).status, 401);
  assert.match(await (await request("/login?totp=setup", { cookie: enrollment, html: true })).text(), /Set up two-factor authentication/);

  const enable = "/api/session/two-factor/enable";
  const verify = "/api/session/two-factor/verify-totp";
  const recover = "/api/session/two-factor/verify-backup-code";
  const setup = await request(enable, { cookie: enrollment, body: { password } });
  assert.equal(setup.status, 200, await setup.clone().text());
  const { totpURI, backupCodes } = await setup.json();
  const secret = new URL(totpURI).searchParams.get("secret");
  const currentCode = () => createOTP(base32.decode(secret)).totp();
  assert(backupCodes.length > 0);
  assert.equal((await request(recover, { cookie: enrollment, body: { code: backupCodes[0] } })).status, 401);
  const confirmation = await request(verify, { cookie: enrollment, body: { code: await currentCode() } });
  assert.equal(confirmation.status, 200, await confirmation.clone().text());
  const replacement = signedCookie(confirmation, "session_token");
  assert(replacement);
  assert.equal((await request("/api/v2/links", { cookie: replacement })).status, 401);
  assert.equal((await request("/api/session/two-factor/disable", { cookie: replacement, body: { password } })).status, 404);

  async function challenge() {
    const response = await request(signIn, { body: { email, password } });
    assert.deepEqual(await response.json(), { twoFactorRequired: true, setupRequired: false });
    assert.equal(signedCookie(response, "session_token"), undefined);
    const cookie = signedCookie(response, "two_factor");
    assert(cookie);
    return cookie;
  }
  const pending = await challenge();
  assert.equal((await request("/api/v2/links", { cookie: pending })).status, 401);
  const code = await currentCode();
  const incorrect = code.replace(/^./, digit => digit === "0" ? "1" : "0");
  assert.equal((await request(verify, { cookie: pending, body: { code: incorrect } })).status, 401);
  const completed = await request(verify, { cookie: pending, body: { code, trustDevice: true } });
  assert.equal(completed.status, 200, await completed.clone().text());
  assert.equal(signedCookie(completed, "trust_device"), undefined);
  const browserCookie = signedCookie(completed, "session_token");
  const result = await request("/api/v2/links", { cookie: browserCookie });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data[0].id, slug.id);
  const session = await request("/api/session/get-session", { cookie: browserCookie });
  const data = await session.json();
  assert.equal(data.user.email, "Legacy@example.com");
  assert.equal(data.user.twoFactorEnabled, true);
  assert(!("legacyPassword" in data.user));
  assert(!("password" in data.user));
  assert.match(await (await request("/settings", { cookie: browserCookie, html: true })).text(), /Your authenticator is enabled/);

  const recovery = await request(recover, { cookie: await challenge(), body: { code: backupCodes[0] } });
  assert.equal(recovery.status, 200, await recovery.clone().text());
  assert(signedCookie(recovery, "session_token"));
  assert.equal((await request(recover, { cookie: await challenge(), body: { code: backupCodes[0] } })).status, 401);
});
