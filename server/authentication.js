const bcrypt = require("bcryptjs");
const knex = require("./knex");
const { CustomError, deleteCurrentToken } = require("./utils");

let implementation;
function load() {
  return implementation ??= import("./better-auth.mjs");
}

const publicPaths = new Set([
  "/get-session", "/sign-out", "/sign-in/social", "/callback/google", "/callback/oidc",
  "/passkey/generate-authenticate-options", "/passkey/verify-authentication"
]);
const privatePaths = new Set([
  "/passkey/generate-register-options", "/passkey/verify-registration", "/passkey/list-user-passkeys",
  "/passkey/delete-passkey", "/passkey/update-passkey"
]);

function copyCookies(response, res) {
  for (const cookie of response.headers.getSetCookie()) res.append("Set-Cookie", cookie);
}

function headersFor(context, req, { legacy = false } = {}) {
  const headers = context.fromNodeHeaders(req.headers);
  if (req.ip) headers.set("x-kutt-client-ip", req.ip);
  const hasSessionCookie = Object.keys(req.cookies || {}).some(key => key.endsWith("kutt-auth.session_token"));
  if (legacy && !hasSessionCookie && /^[a-zA-Z0-9._~-]{20,512}$/.test(req.cookies?.token || "") && !headers.has("authorization")) {
    // Keep the earlier JSON login contract. Only stored Better Auth tokens resolve.
    headers.set("authorization", "Bearer " + req.cookies.token);
  }
  return headers;
}

async function session(req, res) {
  const context = await load();
  const headers = headersFor(context, req, { legacy: true });
  const response = await context.auth.api.getSession({ headers, asResponse: true });
  copyCookies(response, res);
  if (!response.ok) return null;
  return response.json();
}

async function userForSession(req, res) {
  const result = await session(req, res);
  const context = await load();
  return result?.user ? context.kuttUser(result.user.id) : undefined;
}

async function mount(req, res, next) {
  const context = await load();
  if (!req.path.startsWith(context.authPath + "/")) return next();
  const pathname = req.path.slice(context.authPath.length);
  req.headers["x-kutt-client-ip"] = req.ip || req.socket.remoteAddress;
  if (req.get("host") !== new URL(context.origin).host) return res.sendStatus(404);
  if (privatePaths.has(pathname)) {
    // The cookie parser runs after this route, so Better Auth reads the signed cookie.
    const user = await userForSession(req, res);
    if (!user?.verified || user.banned) return res.sendStatus(401);
  } else if (!publicPaths.has(pathname)) {
    return res.sendStatus(404);
  }
  return context.nodeHandler(req, res);
}

async function passwordLogin(req, res) {
  const context = await load();
  const { email, password } = req.body;
  if (req.get("origin") && req.get("origin") !== context.origin) throw new CustomError("Sign in from the Kutt dashboard.", 403);
  const users = await knex("users").whereRaw("lower(??) = ?", ["email", email.toLowerCase()]).limit(2);
  const user = users.length === 1 ? users[0] : users.find(account => account.email === email);
  if (!user || user.banned || !user.verified) throw new CustomError("Login credentials are wrong.", 401);

  // Better Auth normalizes emails. Preserve access for older Kutt accounts
  // that stored a case-sensitive email without changing the address.
  if (user.email !== user.email.toLowerCase()) {
    if (!await bcrypt.compare(password, user.password)) throw new CustomError("Login credentials are wrong.", 401);
    return verifiedSession(req, res, user);
  }

  // Store a reference so resets and existing Kutt passwords share one source.
  await knex("auth_accounts").insert({
    accountId: String(user.id),
    providerId: "credential",
    userId: user.id,
    password: "kutt:" + user.id
  }).onConflict(["providerId", "accountId"]).ignore();

  const response = await context.auth.api.signInEmail({
    headers: headersFor(context, req),
    body: { email: user.email, password },
    asResponse: true
  });
  if (!response.ok) throw new CustomError("Login credentials are wrong.", 401);
  copyCookies(response, res);
  return (await response.json()).token;
}

async function verifiedSession(req, res, user) {
  const context = await load();
  const headers = headersFor(context, req);
  headers.set("x-kutt-verified-user", String(user.id));
  const response = await context.auth.api.kuttVerifiedSession({ headers, asResponse: true });
  if (!response.ok) throw new CustomError("Could not start a session.", 401);
  copyCookies(response, res);
  return (await response.json()).token;
}

async function logout(req, res) {
  const context = await load();
  const response = await context.auth.api.signOut({
    headers: headersFor(context, req, { legacy: true }),
    asResponse: true
  });
  copyCookies(response, res);
  deleteCurrentToken(res);
}

async function revokeSessions(userId, exceptToken) {
  const query = knex("auth_sessions").where({ userId });
  if (exceptToken) query.whereNot({ token: exceptToken });
  await query.delete();
}

module.exports = { load, mount, session, userForSession, passwordLogin, verifiedSession, logout, revokeSessions };
