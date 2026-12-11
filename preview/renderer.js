const http = require("node:http");
const { chromium } = require("playwright-core");
const startProxy = require("./proxy");

const cache = new Map();
const cacheLimit = 24;
const cacheLifetime = 30 * 60 * 1000;
const imageLimit = 512 * 1024;
let pending;

function removeCached(key) {
  const item = cache.get(key);
  if (!item) return;
  clearTimeout(item.timer);
  cache.delete(key);
}

async function capture(url) {
  const proxy = await startProxy();
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.LINK_SCREENSHOT_CHROMIUM || "/usr/bin/chromium-browser",
      proxy: { server: proxy.url, bypass: "<-loopback>" },
      args: [
        "--disable-quic",
        "--disable-background-networking",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"
      ],
      timeout: 3500
    });
    const page = await browser.newPage({
      viewport: { width: 1120, height: 700 },
      serviceWorkers: "block",
      acceptDownloads: false,
      reducedMotion: "reduce"
    });
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.route("**/*", route =>
      ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.abort());

    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 6500 });
    if (!response?.ok() || !/^(text\/html|application\/xhtml\+xml)\b/i.test(response.headers()["content-type"] || "")) return;
    await page.waitForLoadState("load", { timeout: 1700 }).catch(() => {});
    return await page.screenshot({ type: "jpeg", quality: 76, animations: "disabled", timeout: 2500 });
  } finally {
    proxy.close();
    await browser?.close();
  }
}

function sendImage(res, image) {
  if (!image) {
    res.writeHead(204).end();
    return;
  }
  res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": image.length }).end(image);
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/health" && req.method === "GET") {
    res.writeHead(200).end("OK");
    return;
  }
  if (req.method !== "POST" || req.url !== "/capture" || req.headers["content-type"] !== "text/plain") {
    res.writeHead(404).end();
    return;
  }
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2040) {
        res.writeHead(413).end();
        return;
      }
    }

    const url = URL.parse(raw);
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) {
      res.writeHead(400).end();
      return;
    }
    const key = url.href;
    const existing = cache.get(key);
    if (existing?.expires > Date.now()) {
      cache.delete(key);
      cache.set(key, existing);
      sendImage(res, existing.image);
      return;
    }
    removeCached(key);

    if (pending && pending.key !== key) {
      res.writeHead(503).end();
      return;
    }
    if (!pending) {
      const result = capture(key).then(image => {
        if (!image || image.length > imageLimit) return;
        const timer = setTimeout(() => cache.delete(key), cacheLifetime).unref();
        cache.set(key, { image, timer, expires: Date.now() + cacheLifetime });
        if (cache.size > cacheLimit) removeCached(cache.keys().next().value);
        return image;
      }).catch(() => undefined).finally(() => { pending = undefined; });
      pending = { key, result };
    }
    sendImage(res, await pending.result);
  } catch {
    res.writeHead(400).end();
  }
});
server.requestTimeout = 10_000;
server.listen(Number(process.env.LINK_SCREENSHOT_PORT || 3030), "0.0.0.0");
