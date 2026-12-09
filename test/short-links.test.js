const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const net = require("node:net");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { test } = require("node:test");

const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const target = "https://example.com/article?utm_source=facebook&utm_medium=organic_social&utm_campaign=example_articles";

async function freePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

test("CSV preview and import preserve tagged destinations; click details supplement legacy stats", { timeout: 30_000 }, async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "kutt-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const port = await freePort();
  const env = {
    ...process.env,
    PORT: String(port),
    JWT_SECRET: "disposable-integration-test",
    DB_CLIENT: "better-sqlite3",
    DB_FILENAME: path.join(directory, "data.sqlite"),
    DEFAULT_DOMAIN: "short.example.com",
    CLICK_LOG_ENABLED: "true",
    CLICK_LOG_STORE_IP: "false",
    REDIS_ENABLED: "false",
    TRUST_PROXY: "false",
    ENABLE_RATE_LIMIT: "false",
    OIDC_ENABLED: "false"
  };
  execFileSync(process.execPath, ["node_modules/knex/bin/cli.js", "migrate:latest"], { env });
  const localOnly = `
    process.env.NODE_ENV = "production";
    const net = require("node:net");
    const listen = net.Server.prototype.listen;
    net.Server.prototype.listen = function(port, callback) {
      return listen.call(this, port, "127.0.0.1", callback);
    };
    require("./server/server.js");
  `;
  const server = spawn(process.execPath, ["-e", localOnly], { env, stdio: "pipe" });
  let logs = "";
  server.stderr.on("data", chunk => { logs += chunk; });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("exit", code => reject(new Error(`Kutt exited ${code}: ${logs}`)));
    server.stdout.on("data", output => {
      if (String(output).includes("Ready on")) resolve();
    });
  });
  t.after(async () => {
    if (server.exitCode !== null) return;
    await new Promise(resolve => {
      server.once("exit", resolve);
      server.kill();
    });
  });

  let cookie;
  function request(url, { body, headers = {} } = {}) {
    return fetch(`http://127.0.0.1:${port}${url}`, {
      redirect: "manual",
      method: body === undefined ? "GET" : "POST",
      headers: {
        Accept: "application/json",
        ...(cookie && { Cookie: cookie }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...headers
      },
      ...(body !== undefined && { body: JSON.stringify(body) })
    });
  }

  const csv = `\uFEFFShort URL,Original URL,Title,Tags\r\nhttps://go.example.com/CaseSlug,${target},"A title, with a comma",post\r\nhttps://go.example.com/CaseSlug,https://example.com/other,Duplicate,\r\nhttps://go.example.com/Bad,https://name:pass@example.com/,Invalid,\r\n`;
  assert.equal((await request("/api/v2/links/import", { body: { csv } })).status, 401);
  const setup = await request("/api/v2/auth/create-admin", { body: { email: "owner@example.com", password: "disposable-password" } });
  assert.equal(setup.status, 201);
  const login = await request("/api/v2/auth/login", { body: { email: "owner@example.com", password: "disposable-password" } });
  assert.equal(login.status, 200);
  cookie = "token=" + (await login.json()).token;
  const domainResponse = await request("/api/v2/domains", { body: { address: "go.example.com" } });
  assert.equal(domainResponse.status, 200);
  const domain = await domainResponse.json();

  const preview = await (await request("/api/v2/links/import", { body: { csv } })).json();
  assert.deepEqual(preview.results.map(row => row.status), ["ready", "duplicate", "invalid"]);
  assert.equal((await (await request("/api/v2/links")).json()).total, 0);

  const imported = await (await request("/api/v2/links/import", { body: { csv, dryRun: false } })).json();
  assert.deepEqual(imported.results.map(row => row.status), ["imported", "duplicate", "invalid"]);
  const [link] = (await (await request("/api/v2/links")).json()).data;
  assert.equal(link.address, "CaseSlug");
  assert.equal(link.target, target);
  assert.equal(link.description, "A title, with a comma\nTags: post");
  const repeat = await (await request("/api/v2/links/import", { body: { csv, dryRun: false } })).json();
  assert.equal(repeat.results[0].status, "already_exists");
  assert.equal((await (await request("/api/v2/links")).json()).total, 1);

  function redirect(headers) {
    return new Promise((resolve, reject) => {
      const request = http.get({
        hostname: "127.0.0.1", port, path: "/CaseSlug",
        headers: { Host: "go.example.com", ...headers }
      }, response => {
        response.resume();
        resolve({ status: response.statusCode, location: response.headers.location });
      });
      request.on("error", reject);
    });
  }
  const click = await redirect({
    "User-Agent": userAgent, Referer: "https://facebook.com/example?secret=abc#token", "CF-IPCountry": "US"
  });
  assert.deepEqual(click, { status: 302, location: target });
  const bot = await redirect({ "User-Agent": "facebookexternalhit/1.1" });
  assert.deepEqual(bot, { status: 302, location: target });

  let stats;
  for (let attempt = 0; attempt < 40; attempt++) {
    stats = await (await request(`/api/v2/links/${link.id}/stats`)).json();
    if (stats.recentClicks?.length === 2 && stats.visit_count === 1) break;
    await wait(50);
  }
  assert.equal(stats.recentClicks?.length, 2, logs);
  assert.equal(stats.visit_count, 1);
  assert.equal(stats.lastDay.total, 1);
  const event = stats.recentClicks.find(row => !row.is_bot);
  assert.equal(event.referrer, "https://facebook.com/example");
  assert.equal(event.country, "US");
  assert.equal(event.browser, "chrome");
  assert.equal(event.ip_address, null);
  assert.ok(Date.parse(event.clicked_at));
  assert.equal(stats.recentClicks.filter(row => row.is_bot).length, 1);
  const page = await request(`/api/v2/links/${link.id}/stats`, { headers: { Accept: "text/html" } });
  const statsPage = await page.text();
  assert.match(statsPage, /Recent clicks/);
  assert.match(statsPage, /Top social referrers/);
  assert.match(statsPage, /Top UTM campaigns/);
  assert.equal(event.utm_source, "facebook");
  assert.equal(event.utm_medium, "organic_social");
  assert.equal(event.utm_campaign, "example_articles");
  assert.equal(event.social_referrer, "Facebook");
  assert.equal(event.referrer_host, "facebook.com");
  for (const [column, value] of Object.entries({
    referrer_host: "facebook.com", social_referrer: "Facebook", utm_source: "facebook",
    utm_medium: "organic_social", utm_campaign: "example_articles"
  })) {
    assert.deepEqual(stats.breakdowns.find(report => report.column === column).rows, [{ value, total: 1 }]);
  }

  const stream = await request("/stats?view=clicks&dimension=utm_campaign&value=example_articles&visitor=browser", {
    headers: { Accept: "text/html" }
  });
  assert.equal(stream.status, 200);
  assert.equal(stream.headers.get("cache-control"), "private, no-store");
  const streamHtml = await stream.text();
  assert.match(streamHtml, /go\.example\.com\/CaseSlug/);
  assert.match(streamHtml, /Campaign: example_articles/);
  assert.doesNotMatch(streamHtml, /<td>Suspected bot<\/td>/);
  const allClicks = await request("/stats?view=clicks", { headers: { Accept: "text/html" } });
  assert.match(await allClicks.text(), /<td>Suspected bot<\/td>/);
  assert.equal((await request("/stats?view=clicks&dimension=ip_address&value=foo")).status, 400);
  // Record a legacy visit bucket with no corresponding row in click_events.
  execFileSync(process.execPath, ["-e", `
    const db = require("better-sqlite3")(process.env.DB_FILENAME);
    db.transaction(() => {
      const visit = db.prepare("select * from visits limit 1").get();
      db.prepare("insert into visits (link_id, user_id, total, countries, referrers, created_at) values (?, ?, 7, ?, ?, datetime('now', '-2 days'))")
        .run(visit.link_id, visit.user_id, '{"us":7}', '{"m.facebook.com":7}');
      db.prepare("update links set visit_count = visit_count + 7 where id = ?").run(visit.link_id);
    })();
    db.close();
  `], { env });
  const overview = await request("/stats?domain=" + domain.id, { headers: { Accept: "text/html" } });
  assert.equal(overview.status, 200);
  assert.equal(overview.headers.get("cache-control"), "private, no-store");
  const overviewHtml = await overview.text();
  assert.match(overviewHtml, /Tracked visits · selected range<\/dt><dd>8<\/dd>/);
  assert.match(overviewHtml, /Tracked visits · all time<\/dt><dd>8<\/dd>/);
  assert.match(overviewHtml, /m\.facebook\.com/);
  assert.match(overviewHtml, /Logged redirects<\/dt><dd><a [^>]+>2<\/a>/);
  assert.match(overviewHtml, /Likely human clicks<\/dt><dd><a [^>]+>1<\/a>/);
  assert.match(overviewHtml, /Suspected bot clicks<\/dt><dd><a [^>]+>1<\/a>/);
  assert.match(overviewHtml, /Top countries/);
  assert.match(overviewHtml, /id="workspace-nav"/);
  assert.match(overviewHtml, /go\.example\.com\/CaseSlug/);
  const botStream = await request("/stats?view=clicks&visitor=bot&domain=" + domain.id, {
    headers: { Accept: "text/html" }
  });
  const botHtml = await botStream.text();
  assert.match(botHtml, /<td>Suspected bot<\/td>/);
  assert.doesNotMatch(botHtml, /<td>Likely human<\/td>/);
  assert.equal((await request("/stats?domain=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")).status, 404);
  const olderDate = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
  execFileSync(process.execPath, ["-e", `
    const db = require("better-sqlite3")(process.env.DB_FILENAME);
    const date = process.argv[1];
    const linkId = db.prepare("select id from links limit 1").pluck().get();
    db.prepare("insert into visits (link_id, total, created_at) values (?, 5, ?)").run(linkId, date + " 12:00:00");
    db.prepare("insert into click_events (link_id, clicked_at, is_bot, method, browser, os, utm_source) values (?, ?, 0, 'GET', 'other', 'other', 'older_source')")
      .run(linkId, Date.parse(date + "T12:00:00Z"));
    db.close();
  `, olderDate], { env });
  const customDates = new URLSearchParams({ period: "custom", from: olderDate, to: olderDate });
  const olderOverview = await request("/stats?" + customDates, { headers: { Accept: "text/html" } });
  assert.match(await olderOverview.text(), /Tracked visits · selected range<\/dt><dd>5<\/dd>/);
  const olderClickStream = await request("/stats?view=clicks&" + customDates, { headers: { Accept: "text/html" } });
  assert.match(await olderClickStream.text(), /Source: older_source/);
  const allDates = await request("/stats?view=clicks&period=all", { headers: { Accept: "text/html" } });
  assert.match(await allDates.text(), /Source: older_source/);
  const defaultDates = await request("/stats?view=clicks", { headers: { Accept: "text/html" } });
  assert.doesNotMatch(await defaultDates.text(), /Source: older_source/);
  assert.equal((await request("/stats?period=custom&from=2026-02-30&to=2026-03-02")).status, 400);
  const settings = await request("/api/v2/users/default-link-domain", {
    body: { default_link_domain: "go.example.com" }
  });
  assert.equal(settings.status, 200);
  assert.deepEqual(await settings.json(), { default_link_domain: "go.example.com" });
  const homepage = await (await request("/", { headers: { Accept: "text/html" } })).text();
  assert.match(homepage, /value="go\.example\.com" selected/);
  assert.match(homepage, /<dialog[^>]*id="duplicate-link-dialog"/);
  const table = await (await request("/api/v2/links", { headers: { Accept: "text/html" } })).text();
  assert.match(table, /aria-label="Duplicate link"/);
  assert.equal((await request("/api/v2/users/default-link-domain", {
    body: { default_link_domain: "not-owned.example.com" }
  })).status, 400);
  const loginPage = await request("/api/v2/auth/login", {
    body: { email: "owner@example.com", password: "disposable-password" },
    headers: { Accept: "text/html", "HX-Request": "true" }
  });
  assert.equal(loginPage.headers.get("HX-Redirect"), "/stats");
  cookie = undefined;
  assert.equal((await request("/stats?view=clicks")).status, 401);
  assert.equal((await request(`/api/v2/links/${link.id}/stats`)).status, 401);
});
