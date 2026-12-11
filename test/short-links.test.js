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
    BETTER_AUTH_URL: "http://127.0.0.1:" + port,
    JWT_SECRET: "disposable-integration-test",
    DB_CLIENT: "better-sqlite3",
    DB_FILENAME: path.join(directory, "data.sqlite"),
    ...(process.env.KUTT_TEST_PG_PORT && {
      DB_CLIENT: "pg",
      DB_HOST: "127.0.0.1",
      DB_PORT: process.env.KUTT_TEST_PG_PORT,
      DB_NAME: "kutt_features_test",
      DB_USER: os.userInfo().username,
      DB_PASSWORD: "",
      DB_SSL: "false"
    }),
    DEFAULT_DOMAIN: "short.example.com",
    CLICK_LOG_ENABLED: "true",
    DISALLOW_ANONYMOUS_LINKS: "true",
    CLICK_LOG_STORE_IP: "false",
    CLICK_LOG_TRUST_CLOUDFLARE_LOCATION: "true",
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
  function request(url, { body, headers = {}, method = body === undefined ? "GET" : "POST" } = {}) {
    return fetch(`http://127.0.0.1:${port}${url}`, {
      redirect: "manual",
      method,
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
  assert.equal((await request("/api/v2/links/folders")).status, 401);
  const setup = await request("/api/v2/auth/create-admin", { body: { email: "owner@example.com", password: "disposable-password" } });
  assert.equal(setup.status, 201);
  const login = await request("/api/v2/auth/login", { body: { email: "owner@example.com", password: "disposable-password" } });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { twoFactorRequired: true, setupRequired: true });
  const enrollment = login.headers.getSetCookie().find(value => value.startsWith("kutt-auth.session_token=")).split(";")[0];
  assert.equal((await request("/api/v2/links", { headers: { Cookie: enrollment } })).status, 401);
  cookie = "token=" + (await setup.json()).token;
  const domainResponse = await request("/api/v2/domains", { body: { address: "go.example.com" } });
  assert.equal(domainResponse.status, 200);
  const domain = await domainResponse.json();

  for (const table of ["users", "domains"]) {
    const response = await request("/api/v2/" + table + "/admin", { headers: { Accept: "text/html" } });
    assert.equal(response.status, 200, logs);
    const html = await response.text();
    assert.match(html, table === "users" ? /owner@example\.com/ : /go\.example\.com/);
  }

  const preview = await (await request("/api/v2/links/import", { body: { csv } })).json();
  assert.deepEqual(preview.results.map(row => row.status), ["ready", "duplicate", "invalid"]);
  assert.equal((await (await request("/api/v2/links")).json()).total, 0);

  const imported = await (await request("/api/v2/links/import", { body: { csv, dryRun: false } })).json();
  assert.deepEqual(imported.results.map(row => row.status), ["imported", "duplicate", "invalid"]);
  const [link] = (await (await request("/api/v2/links")).json()).data;
  assert.equal(link.address, "CaseSlug");
  assert.equal(link.target, target);
  assert.deepEqual(link.tags, ["post"]);
  assert.equal(link.description, "A title, with a comma\nTags: post");
  const repeat = await (await request("/api/v2/links/import", { body: { csv, dryRun: false } })).json();
  assert.equal(repeat.results[0].status, "already_exists");
  assert.equal((await (await request("/api/v2/links")).json()).total, 1);

  function redirect(headers, url = "/CaseSlug") {
    return new Promise((resolve, reject) => {
      const request = http.get({
        hostname: "127.0.0.1", port, path: url,
        headers: { Host: "go.example.com", ...headers }
      }, response => {
        response.resume();
        resolve({ status: response.statusCode, location: response.headers.location });
      });
      request.on("error", reject);
    });
  }
  const click = await redirect({
    "User-Agent": userAgent, Referer: "https://facebook.com/example?secret=abc#token", "CF-IPCountry": "US",
    "CF-Region-Code": "CA", "CF-IPCity": "San Francisco"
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
  assert.equal(event.region, "CA");
  assert.equal(event.city, "San Francisco");
  assert.equal(event.browser, "chrome");
  assert.equal(event.ip_address, null);
  assert.ok(Date.parse(event.clicked_at));
  assert.equal(stats.recentClicks.filter(row => row.is_bot).length, 1);
  const page = await request(`/api/v2/links/${link.id}/stats`, { headers: { Accept: "text/html" } });
  const statsPage = await page.text();
  assert.match(statsPage, /Recent clicks/);
  const statsHeading = statsPage.match(/<div class="report-heading stats-info">([\s\S]*?)<main id="stats">/)[1];
  assert.match(statsHeading, /<p class="stats-description">A title, with a comma\nTags: post<\/p>\s*<a class="stats-short-link"/);
  assert.doesNotMatch(statsHeading, /class="stats-expiration"/);
  assert.match(statsHeading, /class="link-tags" aria-label="Link tags">\s*<a href="\/dashboard\/links\?tag&#x3D;post" data-tag-color="gray">post<\/a>/);
  assert.match(statsPage, /<h3 class="dashboard-breakdown-title" id="dashboard-card-sources">Traffic sources<\/h3>/);
  assert.match(statsPage, /<h3 class="dashboard-breakdown-title" id="dashboard-card-locations">Locations<\/h3>/);
  assert.equal([...statsPage.matchAll(/data-dashboard-panel>/g)].length, 9);
  assert.match(statsPage, /id="dashboard-tab-utm_campaign" aria-controls="dashboard-panel-utm_campaign"/);
  assert.match(statsPage, /Top social referrers/);
  assert.match(statsPage, /Top UTM campaigns/);
  assert.match(statsPage, /San Francisco, CA, US/);
  assert.match(statsPage, /data-geography="[^"]*-122\.41942,37\.77493/);
  assert.match(statsPage, /data-geography="[^"]*-119\.591,36\.75/);
  assert.doesNotMatch(statsPage, /data-geography-level|Country map|map-tooltip/);
  assert.match(statsPage, /<\/main>\s*<section class="geography-report"[\s\S]*?<\/section>\s*<section class="link-stat-card link-os-card"/);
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
  assert.doesNotMatch(streamHtml, /id="click-details-/);
  assert.match(streamHtml, /data-display-field="utm" hidden>Campaign: example_articles<\/span>/);
  assert.doesNotMatch(streamHtml, /<span class="activity-badge" data-display-field="visitor">Suspected bot<\/span>/);
  const allClicks = await request("/stats?view=clicks", { headers: { Accept: "text/html" } });
  assert.match(await allClicks.text(), /<span class="activity-badge" data-display-field="visitor">Link preview or prefetch<\/span>/);
  assert.equal((await request("/stats?view=clicks&dimension=ip_address&value=foo")).status, 400);
  // Record a legacy visit bucket with no corresponding row in click_events.
  execFileSync(process.execPath, ["-e", `
    const db = require("./server/knex");
    const { dateToUTC } = require("./server/utils");
    db.transaction(async trx => {
      const visit = await trx("visits").first();
      await trx("visits").insert({
        link_id: visit.link_id, user_id: visit.user_id, total: 7,
        countries: { us: 7 }, referrers: { "m.facebook.com": 7 },
        created_at: dateToUTC(Date.now() - 2 * 86400000)
      });
      await trx("links").where("id", visit.link_id).increment("visit_count", 7);
    }).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.destroy());
  `], { env });
  const overview = await request("/stats?domain=" + domain.id, { headers: { Accept: "text/html" } });
  assert.equal(overview.status, 200);
  assert.equal(overview.headers.get("cache-control"), "private, no-store");
  const overviewHtml = await overview.text();
  const clickSummary = overviewHtml.match(/<section class="dashboard-click-summary">([\s\S]*?)<\/section>/)[1];
  assert.match(clickSummary, /Tracked visits · selected range<\/dt><dd>8<\/dd>/);
  assert.match(clickSummary, /Tracked visits · all time<\/dt><dd>8<\/dd>/);
  assert.doesNotMatch(overviewHtml, /historical-counts/);
  assert.match(overviewHtml, /m\.facebook\.com/);
  assert.match(overviewHtml, /Logged redirects<\/dt><dd><a [^>]+>2<\/a>/);
  assert.match(overviewHtml, /Browser-like<\/dt><dd><a [^>]+>1<\/a>/);
  assert.match(overviewHtml, /Link previews<\/dt><dd><a [^>]+>1<\/a>/);
  assert.match(overviewHtml, /Top countries/);
  assert.match(overviewHtml, /Top states and regions/);
  assert.match(overviewHtml, /San Francisco, CA, US/);
  assert.match(overviewHtml, /data-geography="[^"]*San Francisco, CA, US/);
  assert.match(overviewHtml, /src="\/scripts\/geography-map\.mjs"/);
  assert.match(overviewHtml, /class="geography-report"/);
  assert.doesNotMatch(overviewHtml, /data-geography-level/);
  const cityStream = await request("/stats?view=clicks&dimension=city&value=San+Francisco%2C+CA%2C+US", {
    headers: { Accept: "text/html" }
  });
  assert.equal(cityStream.status, 200, logs);
  const cityHtml = await cityStream.text();
  assert.equal((cityHtml.match(/<time datetime=/g) || []).length, 1);
  assert.match(cityHtml, /San Francisco, CA, US/);
  assert(overviewHtml.indexOf("<h2>Click summary</h2>") < overviewHtml.indexOf("<h2>Tracked visits over time</h2>"));
  assert.match(overviewHtml, /id="workspace-nav"/);
  assert.match(overviewHtml, /go\.example\.com\/CaseSlug/);
  const botStream = await request("/stats?view=clicks&visitor=preview&domain=" + domain.id, {
    headers: { Accept: "text/html" }
  });
  const botHtml = await botStream.text();
  assert.match(botHtml, /<span class="activity-badge" data-display-field="visitor">Link preview or prefetch<\/span>/);
  assert.doesNotMatch(botHtml, /<span class="activity-badge" data-display-field="visitor">Browser-like<\/span>/);
  assert.equal((await request("/stats?domain=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")).status, 404);
  const olderDate = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
  execFileSync(process.execPath, ["-e", `
    const db = require("./server/knex");
    const { dateToUTC } = require("./server/utils");
    const time = Date.parse(process.argv[1] + "T12:00:00Z");
    db.transaction(async trx => {
      const link = await trx("links").select("id").first();
      await trx("visits").insert({ link_id: link.id, total: 5, created_at: dateToUTC(time) });
      await trx("click_events").insert({
        link_id: link.id, clicked_at: time, is_bot: false, method: "GET",
        browser: "other", os: "other", utm_source: "older_source"
      });
    }).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.destroy());
  `, olderDate], { env });
  const customDates = new URLSearchParams({ period: "custom", from: olderDate, to: olderDate });
  const olderOverview = await request("/stats?" + customDates, { headers: { Accept: "text/html" } });
  const olderDashboard = await olderOverview.text();
  assert(olderDashboard.includes(`<li>${olderDate} UTC, 5 visits</li>`));
  const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", timeZone: "UTC" })
    .format(new Date(olderDate));
  assert(olderDashboard.includes(`data-start-label="${shortDate}" data-end-label="${shortDate}"`));
  assert.equal((olderDashboard.match(/id="dashboard-visit-chart"/g) || []).length, 1);
  assert.match(olderDashboard, /data-max="8" data-step="2"/);
  assert.match(olderDashboard, /src="\/scripts\/dashboard-chart\.js" defer/);
  assert.doesNotMatch(olderDashboard, /Counts by interval/);
  const groupedDashboard = await (await request("/?period=custom&from=2026-01-01&to=2026-03-20", {
    headers: { Accept: "text/html" }
  })).text();
  assert.match(groupedDashboard, /Grouped in 2-day intervals/);
  assert.match(groupedDashboard, /2026-01-01 to 2026-01-02 UTC, 0 visits/);
  assert.match(groupedDashboard, /2026-03-20 UTC, 0 visits/);
  const olderClickStream = await request("/stats?view=clicks&" + customDates, { headers: { Accept: "text/html" } });
  assert.match(await olderClickStream.text(), /data-display-field="utm" hidden>Source: older_source<\/span>/);
  const allDates = await request("/stats?view=clicks&period=all", { headers: { Accept: "text/html" } });
  assert.match(await allDates.text(), /data-display-field="utm" hidden>Source: older_source<\/span>/);
  const defaultDates = await request("/stats?view=clicks", { headers: { Accept: "text/html" } });
  assert.doesNotMatch(await defaultDates.text(), /data-display-field="utm" hidden>Source: older_source<\/span>/);
  assert.equal((await request("/stats?period=custom&from=2026-02-30&to=2026-03-02")).status, 400);
  const settings = await request("/api/v2/users/default-link-domain", {
    body: { default_link_domain: "go.example.com" }
  });
  assert.equal(settings.status, 200);
  assert.deepEqual(await settings.json(), { default_link_domain: "go.example.com" });
  const dashboard = await request("/", { headers: { Accept: "text/html" } });
  assert.equal(dashboard.status, 200);
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /<h1>Dashboard<\/h1>/);
  assert.match(dashboardHtml, /href="\/" aria-label="[^"]+ dashboard"/);
  assert.ok(dashboardHtml.indexOf('aria-label="Dashboard"') < dashboardHtml.indexOf('aria-label="Links"'));
  const homepage = await (await request("/dashboard/links", { headers: { Accept: "text/html" } })).text();
  assert.match(homepage, /<h1>Links<\/h1>/);
  assert.match(homepage, /value="go\.example\.com" data-short-base="https?:\/\/go\.example\.com\/" selected/);
  assert.match(homepage, /data-shortener-previews/);
  const duplicatePage = await request("/link/duplicate/" + link.id, { headers: { Accept: "text/html" } });
  assert.equal(duplicatePage.status, 200);
  assert.equal(duplicatePage.headers.get("cache-control"), "private, no-store");
  const duplicateHtml = await duplicatePage.text();
  assert.match(duplicateHtml, /<h1>Duplicate link<\/h1>/);
  assert.match(duplicateHtml, /name="duplicate_link_source"/);
  assert.match(duplicateHtml, /data-browser-preview/);
  assert.doesNotMatch(duplicateHtml, /data-creator-option|data-qr-editor/);
  assert.doesNotMatch(homepage, /name="show_advanced"|data-creator-option/);
  assert.match(homepage, /class="advanced-input-wrapper shortener-credentials"/);
  const table = await (await request("/api/v2/links", { headers: { Accept: "text/html" } })).text();
  assert.match(table, /aria-label="Duplicate link"/);
  assert.equal((await request("/api/v2/users/default-link-domain", {
    body: { default_link_domain: "not-owned.example.com" }
  })).status, 400);
  const loginPage = await request("/api/v2/auth/login", {
    body: { email: "owner@example.com", password: "disposable-password" },
    headers: { Accept: "text/html", "HX-Request": "true" }
  });
  assert.equal(loginPage.headers.get("HX-Redirect"), "/login?totp=setup");
  const catalogPath = "/api/v2/links/catalog";
  async function catalogAction(body) {
    const response = await request(catalogPath, { body });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  const { folders: [folder] } = await catalogAction({ kind: "folder", action: "save", name: "Example project" });
  const foldersResponse = await request("/api/v2/links/folders");
  assert.equal(foldersResponse.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await foldersResponse.json(), { folders: [{ id: folder.id, name: folder.name }] });
  const { presets: [preset] } = await catalogAction({
    kind: "preset", action: "save", name: "Organic Facebook", source: "facebook", medium: "organic_social"
  });
  assert.equal(preset.source, "facebook");
  const metadata = await request("/api/v2/links/" + link.id, {
    method: "PATCH", body: { folder: String(folder.id), tags: "Post, Launch, post", track_conversions: true }
  });
  assert.equal(metadata.status, 200, await metadata.clone().text());
  assert.deepEqual((await metadata.json()).tags, ["launch", "post"]);

  const filters = new URLSearchParams({ folder: String(folder.id), tag: "launch" });
  assert.equal((await (await request("/api/v2/links?" + filters)).json()).total, 1);
  const exportedLinks = await request("/api/v2/links/export?" + filters);
  assert.match(exportedLinks.headers.get("content-disposition"), /kutt-links\.csv/);
  const linksCsv = await exportedLinks.text();
  assert.match(linksCsv, /"Example project","on"/);
  assert.match(linksCsv, /launch, post/);
  const clickExport = await (await request("/stats?view=clicks&export=csv&visitor=preview&" + filters)).text();
  assert.match(clickExport, /Link preview or prefetch/);
  assert.doesNotMatch(clickExport, /Browser-like/);

  const tracked = await redirect({ "User-Agent": userAgent });
  const landing = new URL(tracked.location);
  const clickId = landing.searchParams.get("kutt_click");
  assert.match(clickId, /^[a-f0-9-]{36}$/);
  assert.equal(landing.searchParams.get("utm_source"), "facebook");
  const emptyAgent = await redirect({ "User-Agent": "" });
  assert.equal(emptyAgent.location, target);
  const previewRedirect = await redirect({ "User-Agent": userAgent, "Sec-Purpose": "prefetch" });
  assert.equal(previewRedirect.location, target);
  let eventResponse;
  for (let attempt = 0; attempt < 40; attempt++) {
    eventResponse = await request("/api/v2/conversions", {
      body: { click_id: clickId, event_id: "signup-101", event: "sign_up" }
    });
    if (eventResponse.status !== 404) break;
    await wait(50);
  }
  assert.equal(eventResponse.status, 200, await eventResponse.clone().text());
  assert.equal((await request("/api/v2/conversions", {
    body: { click_id: clickId, event_id: "signup-101", event: "sign_up" }
  })).status, 200);
  assert.equal((await request("/api/v2/conversions", {
    body: { click_id: clickId, event_id: "signup-101", event: "purchase" }
  })).status, 409);
  const campaignReport = await (await request("/stats?" + filters, { headers: { Accept: "text/html" } })).text();
  assert.match(campaignReport, /Compared with the previous period/);
  assert.match(campaignReport, /had 1 logged redirects/);
  assert.match(campaignReport, /Top folders/);
  assert.match(campaignReport, /Top tags/);
  assert.match(campaignReport, /<strong>1<\/strong> outcomes reported/);
  assert.match(campaignReport, /sign_up/);
  const clicksReport = await (await request("/stats?view=clicks&visitor=unknown&" + filters, {
    headers: { Accept: "text/html" }
  })).text();
  assert.match(clicksReport, /<span class="activity-badge" data-display-field="visitor">Unclassified<\/span>/);

  const savedTag = { kind: "tag", action: "save", name: " reusable ", color: "purple" };
  assert((await catalogAction(savedTag)).tags.some(tag => tag.name === "reusable"));
  assert((await (await request("/api/v2/links/tags")).json()).tags.includes("reusable"));
  assert.equal((await (await request("/api/v2/links?tag=reusable")).json()).total, 0);
  const assign = await request("/api/v2/links/" + link.id, {
    method: "PATCH", body: { tags: "post,launch,reusable" }
  });
  assert.equal(assign.status, 200);
  assert.equal((await (await request("/api/v2/links?tag=reusable")).json()).total, 1);
  await catalogAction({ kind: "tag", action: "save", oldName: "Reusable", name: "renamed" });
  const catalogHtml = await (await request("/manage/links/tags", { headers: { Accept: "text/html" } })).text();
  assert.match(catalogHtml, /data-catalog-entry="renamed"[\s\S]*?data-tag-color="purple"/);
  await catalogAction({ kind: "tag", action: "save", oldName: "renamed", name: "renamed", color: "green" });
  const coloredLink = await (await request("/api/v2/links?tag=renamed")).json();
  assert.equal(coloredLink.data[0].tagLinks.find(tag => tag.name === "renamed").color, "green");
  assert.equal((await (await request("/api/v2/links?tag=reusable")).json()).total, 0);
  assert.equal((await (await request("/api/v2/links?tag=renamed")).json()).total, 1);
  const unassign = await request("/api/v2/links/" + link.id, {
    method: "PATCH", body: { tags: "post,launch" }
  });
  assert.equal(unassign.status, 200);
  const refreshedTags = await (await request("/api/v2/links/tags")).json();
  assert(refreshedTags.tags.includes("renamed"));
  assert(refreshedTags.tagOptions.some(tag => tag.name === "renamed" && tag.color === "green"));
  await request("/api/v2/links/" + link.id, { method: "PATCH", body: { tags: "post,launch,renamed" } });
  await catalogAction({ kind: "tag", action: "delete", oldName: "renamed" });
  assert.equal((await (await request("/api/v2/links?tag=renamed")).json()).total, 0);
  assert(!(await (await request("/api/v2/links/tags")).json()).tags.includes("renamed"));
  await catalogAction({ kind: "folder", action: "delete", id: String(folder.id) });
  const [stillListed] = (await (await request("/api/v2/links")).json()).data;
  assert.equal(stillListed.id, link.id);
  assert.equal(stillListed.folder_id, null);
  execFileSync(process.execPath, ["-e", `
    const db = require("./server/knex");
    db("links").where({ address: "CaseSlug" }).first().then(link =>
      db("click_events").insert(Array.from({ length: 22 }, (_, index) => ({
        link_id: link.id, clicked_at: Date.now() - 60000 + index, is_bot: false, method: "GET",
        browser: "other", os: "other", utm_source: "pager-only", utm_content: "click-" + index
      })))
    ).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.destroy());
  `], { env });
  const filteredClicks = "/stats?view=clicks&period=all&dimension=utm_source&value=pager-only";
  const htmlHeaders = { headers: { Accept: "text/html" } };
  const pageOne = await (await request(filteredClicks, htmlHeaders)).text();
  assert.equal((pageOne.match(/class="links-list-pager click-stream-list-pager"/g) || []).length, 1);
  assert.equal((pageOne.match(/<time datetime=/g) || []).length, 10);
  assert.match(pageOne, /data-display-field="utm" hidden>Content: click-21<\/span>/);
  assert.doesNotMatch(pageOne, /data-display-field="utm" hidden>Content: click-11<\/span>/);
  const nextHref = pageOne.match(/<a href="([^"]+)" rel="next"/)[1]
    .replaceAll("&amp;", "&").replaceAll("&#x3D;", "=");
  const next = new URL(nextHref, "https://example.test");
  assert.equal(next.searchParams.get("limit"), "10");
  assert.equal(next.searchParams.get("page"), "2");
  assert.equal(next.searchParams.get("value"), "pager-only");
  const pageTwo = await (await request(nextHref, htmlHeaders)).text();
  assert.match(pageTwo, /data-display-field="utm" hidden>Content: click-11<\/span>/);
  assert.doesNotMatch(pageTwo, /data-display-field="utm" hidden>Content: click-21<\/span>/);
  assert.match(pageTwo, /rel="prev"/);
  const biggerPage = await (await request(filteredClicks + "&limit=20", htmlHeaders)).text();
  assert.equal((biggerPage.match(/<time datetime=/g) || []).length, 20);
  assert.match(biggerPage, /Showing 1–20/);
  const lastPage = await (await request(filteredClicks + "&limit=20&page=2", htmlHeaders)).text();
  assert.equal((lastPage.match(/<time datetime=/g) || []).length, 2);
  assert.match(lastPage, /class="report-action" disabled>Next<\/button>/);
  assert.equal((await request(filteredClicks + "&limit=200")).status, 400);
  const allPagedRows = await (await request(filteredClicks + "&limit=10&export=csv")).text();
  assert.equal(allPagedRows.trim().split("\n").length, 23);
  const linkStatsPath = "/api/v2/links/" + link.id + "/stats";
  const pagedLinkHtml = await (await request(linkStatsPath + "?click_limit=10", htmlHeaders)).text();
  const recentSection = pagedLinkHtml.match(/<section id="recent-link-clicks"[\s\S]*?<\/section>/)[0];
  assert.equal((recentSection.match(/<time datetime=/g) || []).length, 10);
  assert.equal((recentSection.match(/class="links-list-pager click-stream-list-pager"/g) || []).length, 1);
  assert.doesNotMatch(recentSection, /id="click-details-/);
  assert.match(pagedLinkHtml, /popovertarget="clicks-display"/);
  assert.match(recentSection, /data-display-field="utm" hidden>Content: click-21/);
  assert.match(recentSection, /hx-get="[^"]+section[^"]+recent-clicks/);
  const pagedRecent = await request(linkStatsPath + "?section=recent-clicks&click_page=2&click_limit=20", htmlHeaders);
  assert.equal(pagedRecent.status, 200);
  assert.equal(pagedRecent.headers.get("cache-control"), "private, no-store");
  const recentHtml = await pagedRecent.text();
  assert.match(recentHtml, /^<section id="recent-link-clicks"/);
  assert.equal((recentHtml.match(/<time datetime=/g) || []).length, 7);
  assert.doesNotMatch(recentHtml, /class="geography-report"/);
  assert.match(recentHtml, /class="report-action" disabled>Next<\/button>/);
  assert.equal((await (await request(linkStatsPath)).json()).recentClicks.length, 27);
  const editExpiry = await request("/api/v2/links/" + link.id, {
    method: "PATCH", body: { expire_in: "2 days" }
  });
  assert.equal(editExpiry.status, 200);
  const expiringStats = await (await request(linkStatsPath, htmlHeaders)).text();
  assert.match(expiringStats, /class="stats-header-actions">\s*<a class="report-action"[^>]+>All links<\/a>\s*<p class="stats-expiration">Expiration <time datetime="[\dTZ:.-]+">[\d: -]+ UTC<\/time>/);
  const domainParams = { headers: { Accept: "text/html", Origin: "http://127.0.0.1:" + port } };
  const addPage = await (await request("/admin/domains/new", domainParams)).text();
  assert.match(addPage, /<h1>Domains<\/h1>/);
  const addDialog = addPage.match(/<dialog[^>]*id="domain-add-modal"[\s\S]*?<\/dialog>/)[0];
  assert.match(addDialog, /data-open-on-load/);
  assert.match(addDialog, /<h2 id="domain-add-title">Add domain<\/h2>/);
  assert.doesNotMatch(addDialog, /name="banned"/);
  const added = await request("/admin/domains/new", {
    ...domainParams, body: { address: "go.fallback.example.org", homepage: "https://example.org/home" }
  });
  assert.equal(added.status, 303);
  assert.match(added.headers.get("location"), /^\/admin\/domains\/[a-f0-9-]+$/);
  assert.equal((await (await request("/api/v2/domains/admin", {
    headers: { Accept: "text/html" }
  })).text()).includes('class="button action edit"'), true);
  const configPath = "/admin/domains/" + domain.id;
  const domainSettings = await (await request(configPath, domainParams)).text();
  assert.match(domainSettings, /name="inherit_homepage" checked/);
  assert.match(domainSettings, /Missing-link redirect/);
  assert.equal((await request(configPath, { ...domainParams,
    headers: { ...domainParams.headers, Origin: "https://example.com" },
    body: { homepage: "https://example.org/home" }
  })).status, 403);
  const saved = await request(configPath, { ...domainParams,
    body: { homepage: "https://example.org/home", missing_redirect: "https://example.org/missing" } });
  assert.equal(saved.status, 303);
  assert.equal((await redirect({}, "/unknown-route")).location, "https://example.org/missing");
  assert.equal((await redirect({}, "/unknown/route")).location, "https://example.org/missing");
  assert.equal((await redirect({}, "/")).location, "https://example.org/home");
  assert.match(domainSettings, /Short-link hostname/);
  const duplicateHostname = await request(configPath + "/hostname", {
    ...domainParams, body: { address: "go.fallback.example.org" }
  });
  assert.equal(duplicateHostname.status, 409);
  const renamed = await request(configPath + "/hostname", {
    ...domainParams, body: { address: "go.renamed.example.org" }
  });
  assert.equal(renamed.status, 303);
  assert.equal(renamed.headers.get("location"), configPath + "?renamed=1");
  assert.deepEqual(await redirect({ Host: "go.renamed.example.org" }), { status: 302, location: target });
  const renamedLinks = await (await request("/api/v2/links")).json();
  assert(renamedLinks.data.some(item => item.id === link.id && item.link.includes("go.renamed.example.org/CaseSlug")));
  const draft = await request("/api/v2/links/draft-slug?domain=go.renamed.example.org");
  assert.equal(draft.status, 200);
  assert.match((await draft.json()).slug, /^[a-z0-9]{6}$/i);
  assert.equal((await request("/api/v2/links/draft-slug?domain=unowned.example.org")).status, 404);
  for (const url of ["http://127.0.0.1", "http://169.254.169.254", "file:///tmp/preview"]) {
    const blockedPreview = await request("/api/v2/links/preview", { body: { url } });
    assert.deepEqual(await blockedPreview.json(), {});
  }
  const createdPreview = await request("/api/links", {
    headers: { Accept: "text/html", "HX-Request": "true" },
    body: { target: "https://example.org/preview", description: "Preview description" }
  });
  assert.equal(createdPreview.status, 200);
  const previewHtml = await createdPreview.text();
  assert.match(previewHtml, /data-created-url="https?:\/\/short\.example\.com\/[a-z0-9_-]+"/i);
  assert.match(previewHtml, /data-created-target="https:\/\/example\.org\/preview"/);
  assert.match(previewHtml, /data-created-description="Preview description"/);
  const logout = await request("/logout");
  assert.equal(logout.status, 302);
  assert.equal(logout.headers.get("location"), "/login");
  assert.match(logout.headers.get("set-cookie"), /(?:^|, )token=;/);
  assert.equal((await request("/api/v2/links")).status, 401);
  assert.equal(logout.headers.get("cache-control"), "no-store");
  cookie = undefined;
  const homeAfterLogout = await request("/", { headers: { Accept: "text/html" } });
  assert.equal(homeAfterLogout.headers.get("location"), "/login");
  const loginAfterLogout = await request("/login", { headers: { Accept: "text/html" } });
  assert.match(await loginAfterLogout.text(), /class="signin-card"/);
  assert.equal((await request("/stats?view=clicks")).status, 401);
  assert.equal((await request(`/api/v2/links/${link.id}/stats`)).status, 401);
});
