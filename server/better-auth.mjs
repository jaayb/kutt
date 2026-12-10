import { createHash } from "node:crypto";
import { betterAuth } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { bearer } from "better-auth/plugins/bearer";
import { twoFactor } from "better-auth/plugins/two-factor";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import { passkey } from "@better-auth/passkey";
import pg from "pg";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import env from "./env.js";
import knex from "./knex.js";
import utils from "./utils/index.js";

export const authPath = "/api/session";
export const origin = new URL(env.BETTER_AUTH_URL || utils.getSiteURL()).origin;
const site = new URL(origin);
const legacySecret = env.JWT_SECRET || (!env.isProd ? "kutt-local-development" : "");
if (!env.BETTER_AUTH_SECRET && !legacySecret) {
  throw new Error("Set BETTER_AUTH_SECRET for production authentication.");
}
const secret = env.BETTER_AUTH_SECRET ||
  createHash("sha256").update("kutt-better-auth\0" + legacySecret).digest("base64url");

if (!knex.isPostgres && !knex.isSQLite) throw new Error("Better Auth requires PostgreSQL or SQLite.");

const database = knex.isPostgres ? new pg.Pool({
  host: env.DB_HOST, port: env.DB_PORT, database: env.DB_NAME,
  user: env.DB_USER, password: env.DB_PASSWORD, ssl: env.DB_SSL,
  max: Math.max(1, env.DB_POOL_MAX)
}) : new Database(env.DB_FILENAME, { timeout: 5000 });

if (knex.isSQLite) database.pragma("foreign_keys = ON");

function active(user) {
  return Boolean(user?.verified && !user.banned);
}

export function kuttUser(id) {
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId < 1) return;
  return knex("users").where({ id: numericId }).first();
}

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
  throw new Error("Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
}
if (env.OIDC_ENABLED && !(env.OIDC_ISSUER && env.OIDC_CLIENT_ID && env.OIDC_CLIENT_SECRET)) {
  throw new Error("OIDC requires an issuer, client ID, and client secret.");
}

const oidc = env.OIDC_ENABLED ? genericOAuth({
  config: [{
    providerId: "oidc",
    discoveryUrl: env.OIDC_ISSUER.replace(/\/$/, "") + "/.well-known/openid-configuration",
    issuer: env.OIDC_ISSUER,
    clientId: env.OIDC_CLIENT_ID,
    clientSecret: env.OIDC_CLIENT_SECRET,
    scopes: env.OIDC_SCOPE.split(/\s+/).filter(Boolean),
    ...(env.OIDC_PROMPT && { prompt: env.OIDC_PROMPT }),
    pkce: true,
    disableSignUp: true,
    mapProfileToUser(profile) {
      const email = profile[env.OIDC_EMAIL_CLAIM];
      if (profile.email_verified !== true || typeof email !== "string") return { email: "", emailVerified: false };
      return { email: email.toLowerCase(), emailVerified: true };
    }
  }]
}) : null;

const passwordSignInPaths = new Set(["/sign-in/email", "/sign-in/username"]);
const enrollmentLifetime = 10 * 60 * 1000;

async function startVerifiedSession(ctx) {
  const id = ctx.headers.get("x-kutt-verified-user");
  if (!active(await kuttUser(id))) throw new APIError("UNAUTHORIZED");
  const user = await ctx.context.internalAdapter.findUserById(id);
  const session = await ctx.context.internalAdapter.createSession(id);
  if (!user || !session) throw new APIError("UNAUTHORIZED");
  await setSessionCookie(ctx, { session, user });
  return ctx.json({ token: session.token });
}

const internal = {
  id: "kutt-verified-session",
  endpoints: {
    kuttVerifiedSession: createAuthEndpoint.serverOnly({ method: "POST", requireHeaders: true }, startVerifiedSession),
    // Better Auth lowercases email sign-ins. This server-only credential path
    // applies the same factor policy to legacy users with mixed-case emails.
    kuttLegacyPasswordSignIn: createAuthEndpoint("/sign-in/username", {
      method: "POST", requireHeaders: true, metadata: { SERVER_ONLY: true }
    }, startVerifiedSession)
  }
};

export const auth = betterAuth({
  appName: env.SITE_NAME,
  baseURL: origin,
  basePath: authPath,
  trustedOrigins: [origin],
  database,
  secret,
  user: {
    modelName: "users",
    fields: { name: "auth_name", image: "auth_image", emailVerified: "verified", createdAt: "created_at", updatedAt: "updated_at" },
    additionalFields: {
      // Account bootstrap is handled by Kutt. Preserve its required legacy hash
      // column without rebuilding the users table on SQLite or returning hashes.
      legacyPassword: { type: "string", fieldName: "password", input: false, returned: false, defaultValue: "!" }
    }
  },
  session: {
    modelName: "auth_sessions", expiresIn: 7 * 86400, updateAge: 86400, cookieCache: { enabled: false },
    additionalFields: { enrollmentOnly: { type: "boolean", required: false, input: false } }
  },
  account: {
    modelName: "auth_accounts",
    encryptOAuthTokens: true,
    accountLinking: { enabled: true, allowDifferentEmails: false, trustedProviders: [] }
  },
  verification: { modelName: "auth_verifications" },
  advanced: {
    database: { generateId: "serial" },
    cookiePrefix: "kutt-auth",
    ipAddress: { ipAddressHeaders: ["x-kutt-client-ip"] },
    useSecureCookies: site.protocol === "https:"
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    requireEmailVerification: true,
    password: {
      hash: password => bcrypt.hash(password, 12),
      async verify({ hash, password }) {
        if (!hash.startsWith("kutt:")) return false;
        const user = await kuttUser(hash.slice(5));
        return active(user) && bcrypt.compare(password, user.password);
      }
    }
  },
  socialProviders: googleEnabled ? {
    google: {
      clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
      disableSignUp: true,
      mapProfileToUser(profile) {
        if (profile.email_verified !== true) return { email: "", emailVerified: false };
        return { emailVerified: true };
      }
    }
  } : {},
  hooks: {
    before: createAuthMiddleware(async ctx => {
      if (ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code") {
        return { context: { body: { ...ctx.body, trustDevice: false } } };
      }
    })
  },
  databaseHooks: {
    session: { create: { before: async (session, ctx) => {
      if (!active(await kuttUser(session.userId))) return false;
      // The 2FA plugin discards this session on enrolled password logins.
      // Unenrolled users can only use it to set up an authenticator.
      if (session.enrollmentOnly || passwordSignInPaths.has(ctx?.path)) {
        return { data: { ...session, enrollmentOnly: true, expiresAt: new Date(
          new Date(session.createdAt).getTime() + enrollmentLifetime
        ) } };
      }
      return true;
    } } }
  },
  plugins: [
    bearer(),
    twoFactor({ twoFactorTable: "auth_two_factors" }),
    passkey({
      rpID: site.hostname, rpName: env.SITE_NAME, origin,
      schema: { passkey: { modelName: "auth_passkeys" } }
    }),
    ...(oidc ? [oidc] : []),
    internal
  ],
  onAPIError: { errorURL: origin + "/login?auth_error=provider" }
});

export const nodeHandler = toNodeHandler(auth);
export { fromNodeHeaders };
