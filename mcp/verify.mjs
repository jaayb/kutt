import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

test("Kutt tools work over authenticated HTTP and keep raw clicks and credentials out of responses", { timeout: 15_000 }, async t => {
  const id = "7fb0e98c-2f5f-4563-950a-34c2517f46b1";
  const apiKey = "disposable-upstream-api-key";
  const token = "disposable-mcp-bearer-token-test-only";
  const requests = [];
  const api = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    const url = new URL(request.url, "http://localhost");
    requests.push({ path: url.pathname, method: request.method, body, headers: request.headers, query: Object.fromEntries(url.searchParams) });
    response.setHeader("Content-Type", "application/json");
    if (url.searchParams.get("search") === "redirect") {
      response.writeHead(307, { Location: "/unexpected" }).end();
      return;
    }
    if (url.searchParams.get("search") === "unauthorized") {
      response.writeHead(401).end(JSON.stringify({ error: apiKey }));
      return;
    }
    const link = { id, link: "https://go.example.com/articles" };
    const results = {
      "/api/v2/links": request.method === "POST" ? link : { total: 1, data: [link] },
      "/api/v2/links/tags": { tags: ["news"] },
      "/api/v2/links/folders": { folders: [{ id: 2, name: "News" }] },
      "/api/v2/links/catalog": { folders: body?.action === "save" && body.kind === "folder"
        ? [{ id: 2, name: body.name }] : [] },
      "/api/v2/links/import": { results: [{ status: "ready" }] },
      [`/api/v2/links/${id}/stats`]: {
        ...link,
        visit_count: 5,
        lastDay: { total: 3 },
        breakdowns: [{ column: "utm_source", rows: [{ value: "news", total: 3 }] }],
        recentClicks: [{ ip_address: "203.0.113.10" }]
      }
    };
    response.end(JSON.stringify(results[url.pathname] ?? {}));
  }).listen(0, "127.0.0.1");
  await once(api, "listening");
  t.after(() => new Promise(resolve => api.close(resolve)));

  const service = spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {
    env: { ...process.env, KUTT_BASE_URL: `http://127.0.0.1:${api.address().port}`,
      KUTT_API_KEY: apiKey, KUTT_MCP_TOKEN: token, MCP_PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"]
  });
  t.after(async () => {
    if (service.exitCode !== null || service.signalCode !== null) return;
    const exited = once(service, "exit");
    service.kill();
    await exited;
  });
  const port = await new Promise((resolve, reject) => {
    service.once("error", reject);
    service.once("exit", code => reject(new Error(`MCP service exited with code ${code}.`)));
    service.stdout.on("data", chunk => {
      const match = /listening on port (\d+)/.exec(String(chunk));
      if (match) resolve(match[1]);
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const endpoint = new URL("/mcp", base);
  assert.equal(await (await fetch(base + "/healthz")).text(), "ok");
  assert.equal((await fetch(base + "/unknown")).status, 404);
  const unauthenticated = await fetch(endpoint);
  assert.equal(unauthenticated.status, 401);
  assert.match(unauthenticated.headers.get("www-authenticate"), /^Bearer/);
  assert.equal((await fetch(endpoint, { headers: { Authorization: `Bearer ${apiKey}` } })).status, 401);
  const headers = { Authorization: `Bearer ${token}` };
  assert.equal((await fetch(endpoint, { headers: { ...headers, Origin: "https://example.org" } })).status, 403);

  const client = new Client({ name: "kutt-test", version: "0.1.0" });
  await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } }));
  t.after(() => client.close());

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), [
    "kutt_create_link", "kutt_delete_folder", "kutt_delete_tag", "kutt_link_stats",
    "kutt_list_folders", "kutt_list_links", "kutt_list_tags", "kutt_preview_csv",
    "kutt_save_folder", "kutt_save_tag"
  ]);
  assert.equal(tools.find(tool => tool.name === "kutt_create_link").annotations.readOnlyHint, false);

  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  async function result(name, args) {
    const response = await call(name, args);
    assert.ok(!response.isError, JSON.stringify(response));
    return JSON.parse(response.content[0].text);
  }

  assert.equal((await result("kutt_list_links", { search: "press & news", tag: "news", folder: 2, skip: 20 })).total, 1);
  assert.deepEqual(requests.at(-1).query, { search: "press & news", tag: "news", folder: "2", limit: "10", skip: "20" });
  assert.deepEqual(await result("kutt_list_tags"), { tags: ["news"] });

  assert.deepEqual(await result("kutt_list_folders"), { folders: [{ id: 2, name: "News" }] });
  assert.deepEqual(await result("kutt_save_folder", { name: "News" }), { id: 2, name: "News" });
  assert.deepEqual(requests.at(-1).body, { kind: "folder", action: "save", name: "News" });
  assert.deepEqual(await result("kutt_save_folder", { id: 2, name: "Updates" }), { id: 2, name: "Updates" });
  assert.deepEqual(requests.at(-1).body, { kind: "folder", action: "save", id: 2, name: "Updates" });
  assert.deepEqual(await result("kutt_delete_folder", { id: 2 }), { deleted: true, id: 2 });
  assert.deepEqual(requests.at(-1).body, { kind: "folder", action: "delete", id: 2 });
  assert.equal(tools.find(tool => tool.name === "kutt_delete_folder").annotations.destructiveHint, true);

  assert.deepEqual(await result("kutt_save_tag", { name: "News" }), { name: "news" });
  assert.deepEqual(requests.at(-1).body, { kind: "tag", action: "save", name: "News" });
  assert.deepEqual(await result("kutt_save_tag", { oldName: "News", name: "Updates" }), { name: "updates" });
  assert.deepEqual(requests.at(-1).body, { kind: "tag", action: "save", oldName: "News", name: "Updates" });
  assert.deepEqual(await result("kutt_delete_tag", { name: "Updates" }), { deleted: true, name: "updates" });
  assert.deepEqual(requests.at(-1).body, { kind: "tag", action: "delete", oldName: "Updates" });
  assert.equal(tools.find(tool => tool.name === "kutt_delete_tag").annotations.destructiveHint, true);

  const target = "https://example.com/article";
  assert.equal((await result("kutt_create_link", { target, slug: "articles", expiration: "7 days", tags: ["news"] })).id, id);
  assert.deepEqual(requests.at(-1).body, { target, customurl: "articles", expire_in: "7 days", tags: "news" });
  assert.equal(requests.at(-1).method, "POST");

  const stats = await result("kutt_link_stats", { id });
  assert.equal(stats.totalVisits, 5);
  assert.equal(stats.lastDay.total, 3);
  assert.equal(stats.breakdowns[0].rows[0].value, "news");
  assert.doesNotMatch(JSON.stringify(stats), /recentClicks|203\.0\.113\.10/);

  const csv = "Slug,Target\narticles,https://example.com/article";
  assert.equal((await result("kutt_preview_csv", { csv })).results[0].status, "ready");
  assert.deepEqual(requests.at(-1).body, { csv, dryRun: true });

  const callsBeforeValidation = requests.length;
  assert.equal((await call("kutt_create_link", { target: "file:///example" })).isError, true);
  assert.equal(requests.length, callsBeforeValidation);
  assert.equal((await call("kutt_list_links", { search: "redirect" })).isError, true);
  assert.equal(requests.length, callsBeforeValidation + 1);
  const failure = await call("kutt_list_links", { search: "unauthorized" });
  assert.equal(failure.isError, true);
  assert.match(failure.content[0].text, /HTTP 401/);
  assert.ok(!JSON.stringify(failure).includes(apiKey));
  assert.ok(requests.every(request => request.headers["x-api-key"] === apiKey));
  assert.ok(requests.every(request => request.headers.authorization === undefined));
});
