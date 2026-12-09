const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

test("the auth upgrade keeps the existing password, API key, and link owner", { timeout: 30_000 }, async t => {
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
    DISALLOW_REGISTRATION: "true", DISALLOW_ANONYMOUS_LINKS: "true", REDIS_ENABLED: "false",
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

  const api = await fetch(origin + "/api/v2/links", { headers: { "X-API-Key": "fixture-existing-api-key" } });
  assert.equal(api.status, 200, logs);
  const slug = (await api.json()).data[0];
  assert.equal(slug.address, "legacy");
  assert.equal(slug.visit_count, 11);

  for (const [password, expected] of [["incorrect-password", 401], ["existing-password", 200]]) {
    const login = await fetch(origin + "/api/v2/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "Legacy@example.com", password })
    });
    assert.equal(login.status, expected, logs);
    if (expected === 200) {
      const browserCookie = login.headers.getSetCookie().find(cookie => cookie.includes("kutt-auth.session_token")).split(";")[0];
      const result = await fetch(origin + "/api/v2/links", { headers: { Cookie: browserCookie } });
      assert.equal(result.status, 200);
      assert.equal((await result.json()).data[0].id, slug.id);
      const session = await fetch(origin + "/api/session/get-session", { headers: { Cookie: browserCookie } });
      const data = await session.json();
      assert.equal(data.user.email, "Legacy@example.com");
      assert(!("legacyPassword" in data.user));
      assert(!("password" in data.user));
    }
  }
});
