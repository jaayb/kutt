const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { createHash, generateKeyPairSync, randomUUID, sign } = require("node:crypto");
const { mkdtempSync, rmSync } = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const email = "owner@example.com";
const password = "isolated-test-password";
const clientId = "kutt-oidc-test";

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

function cookies(response) {
  return response.headers.getSetCookie().map(cookie => cookie.split(";")[0]).join("; ");
}

test("OIDC links a verified identity to the existing Kutt account", { timeout: 30_000 }, async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kutt-oidc-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const listener = net.createServer();
  const port = await listen(listener);
  await new Promise(resolve => listener.close(resolve));
  const appUrl = "http://127.0.0.1:" + port;

  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const codeExchange = new Map();
  const profiles = new Map();
  let profile = { sub: "owner-oidc-id", email, email_verified: true, name: "Kutt owner" };
  let issuer;
  const provider = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, issuer);
      const json = data => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(data));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        return json({
          issuer, authorization_endpoint: issuer + "/authorize", token_endpoint: issuer + "/token",
          jwks_uri: issuer + "/keys", userinfo_endpoint: issuer + "/userinfo",
          response_types_supported: ["code"], subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"], code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"]
        });
      }
      if (url.pathname === "/keys") {
        return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test-key", use: "sig", alg: "RS256" }] });
      }
      if (url.pathname === "/authorize") {
        assert.equal(url.searchParams.get("client_id"), clientId);
        const callback = new URL(url.searchParams.get("redirect_uri"));
        assert.equal(callback.href, appUrl + "/api/session/callback/oidc");
        assert.equal(url.searchParams.get("code_challenge_method"), "S256");
        const code = randomUUID();
        codeExchange.set(code, {
          profile: { ...profile }, challenge: url.searchParams.get("code_challenge"), nonce: url.searchParams.get("nonce")
        });
        callback.searchParams.set("code", code);
        callback.searchParams.set("state", url.searchParams.get("state"));
        res.writeHead(302, { Location: callback.href }).end();
        return;
      }
      if (url.pathname === "/token") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = new URLSearchParams(Buffer.concat(chunks).toString());
        const authorization = codeExchange.get(body.get("code"));
        assert(authorization);
        codeExchange.delete(body.get("code"));
        const proof = createHash("sha256").update(body.get("code_verifier")).digest("base64url");
        assert.equal(proof, authorization.challenge);
        const now = Math.floor(Date.now() / 1000);
        const jwt = [
          { alg: "RS256", typ: "JWT", kid: "test-key" },
          { ...authorization.profile, iss: issuer, aud: clientId, iat: now, exp: now + 120,
            ...(authorization.nonce && { nonce: authorization.nonce }) }
        ].map(value => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
        const access = randomUUID();
        profiles.set(access, authorization.profile);
        return json({
          access_token: access, token_type: "Bearer", expires_in: 120,
          id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url")
        });
      }
      if (url.pathname === "/userinfo") return json(profiles.get(req.headers.authorization?.slice(7)) || {});
      res.writeHead(404).end();
    } catch {
      res.writeHead(400).end();
    }
  });
  issuer = "http://127.0.0.1:" + await listen(provider);
  t.after(() => new Promise(resolve => provider.close(resolve)));

  const env = { ...process.env, PORT: String(port), BETTER_AUTH_URL: appUrl,
    JWT_SECRET: "disposable-oidc-integration-secret", DB_CLIENT: "better-sqlite3",
    DB_FILENAME: path.join(directory, "data.sqlite"), DEFAULT_DOMAIN: "short.example.com",
    DISALLOW_REGISTRATION: "true", DISALLOW_ANONYMOUS_LINKS: "true", REDIS_ENABLED: "false",
    ENABLE_RATE_LIMIT: "false", OIDC_ENABLED: "true", OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: "private-test-idp-secret" };
  execFileSync(process.execPath, ["node_modules/knex/bin/cli.js", "migrate:latest"], { env });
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

  function request(route, { body, cookie, headers = {} } = {}) {
    return fetch(appUrl + route, { redirect: "manual", method: body ? "POST" : "GET",
      headers: { Accept: "application/json", ...(cookie && { Cookie: cookie }), ...headers,
        ...(body && { "Content-Type": "application/json", Origin: appUrl }) },
      ...(body && { body: JSON.stringify(body) }) });
  }
  const admin = await request("/api/v2/auth/create-admin", { body: { email, password } });
  assert.equal(admin.status, 201, await admin.clone().text());
  const adminCookie = "token=" + (await admin.json()).token;
  const create = await request("/api/v2/links", {
    cookie: adminCookie, body: { target: "https://example.org/oidc-fixture", customurl: "oidcFixture" }
  });
  assert.equal(create.status, 201);
  const link = await create.json();

  async function sso() {
    const start = await request("/api/session/sign-in/social", {
      body: { provider: "oidc", callbackURL: "/stats", errorCallbackURL: "/login?auth_error=provider" }
    });
    assert.equal(start.status, 200, await start.clone().text() + logs);
    const authorize = await fetch((await start.json()).url, { redirect: "manual" });
    assert.equal(authorize.status, 302);
    const callback = new URL(authorize.headers.get("Location"));
    return request(callback.pathname + callback.search, { cookie: cookies(start) });
  }

  assert.equal((await request("/api/session/passkey/list-user-passkeys")).status, 401);
  assert.equal((await request("/api/session/internal/kutt-session", { body: {} })).status, 404);

  const authenticated = await sso();
  assert.equal(authenticated.status, 302, await authenticated.clone().text() + logs);
  assert.equal(new URL(authenticated.headers.get("Location"), appUrl).pathname, "/stats", logs);
  const list = await request("/api/v2/links", { cookie: cookies(authenticated) });
  assert.equal(list.status, 200);
  assert.equal((await list.json()).data[0].id, link.id);

  profile = { sub: "foreign", email: "other@example.com", email_verified: true, name: "Other" };
  const rejected = await sso();
  assert.equal(new URL(rejected.headers.get("Location"), appUrl).pathname, "/login");
  assert.equal((await request("/api/v2/links", { cookie: cookies(rejected) })).status, 401);

  profile = { sub: "unverified", email, email_verified: false, name: "Unverified" };
  const unverified = await sso();
  assert.equal(new URL(unverified.headers.get("Location"), appUrl).pathname, "/login");
  assert.equal((await request("/api/v2/links", { cookie: cookies(unverified) })).status, 401);
});
