const http = require("node:http");
const https = require("node:https");
const { Parser } = require("htmlparser2");
const env = require("../env");

const publicIPv4 = require("../utils/public-ipv4");

const imageTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);

async function readPublic(url, signal, acceptedTypes, maxBytes, redirects = 3) {
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return;
  const address = await publicIPv4(url.hostname, env.LINK_PREVIEW_DNS_SERVER);
  if (!address) return;

  const transport = url.protocol === "https:" ? https : http;
  const response = await new Promise((resolve, reject) => {
    transport.get(url, {
      signal, agent: false, family: 4,
      lookup: (_host, _options, done) => done(null, address, 4),
      headers: { Accept: [...acceptedTypes].join(", "), "User-Agent": "Kutt Link Preview" }
    }, resolve).on("error", reject);
  });

  if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location && redirects > 0) {
    response.destroy();
    return readPublic(URL.parse(response.headers.location, url), signal, acceptedTypes, maxBytes, redirects - 1);
  }

  const type = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (response.statusCode !== 200 || !acceptedTypes.has(type)) {
    response.destroy();
    return;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    const remaining = maxBytes - size;
    chunks.push(chunk.subarray(0, remaining));
    size += chunk.length;
    if (size >= maxBytes) break;
  }
  if (size >= maxBytes && imageTypes.has(type)) return;
  return { url, type, data: Buffer.concat(chunks) };
}

function metadata(html) {
  const tags = new Map();
  let title = "";
  let inTitle = false;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === "title" && !title) inTitle = true;
      if (name !== "meta" || !attributes.content) return;
      const key = (attributes.property || attributes.name)?.toLowerCase();
      if (key && !tags.has(key)) tags.set(key, attributes.content);
    },
    ontext(text) { if (inTitle) title += text; },
    onclosetag(name) { if (name === "title") inTitle = false; }
  });
  parser.end(html.split(/<\/head\s*>/i, 1)[0]);
  function clean(value, max) {
    return (value || "").replace(/\s+/g, " ").trim().slice(0, max);
  }
  return {
    title: clean(tags.get("og:title") || tags.get("twitter:title") || title, 200),
    description: clean(tags.get("og:description") || tags.get("twitter:description") || tags.get("description"), 400),
    image: tags.get("og:image:secure_url") || tags.get("og:image") || tags.get("twitter:image")
  };
}

async function screenshot(value, res) {
  const url = URL.parse(value);
  if (!env.LINK_SCREENSHOT_SERVICE || !url || !["http:", "https:"].includes(url.protocol) ||
      url.username || url.password || url.port) return res.json({});

  try {
    const renderer = new URL("/capture", env.LINK_SCREENSHOT_SERVICE);
    const response = await fetch(renderer, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: url.href,
      redirect: "error",
      signal: AbortSignal.timeout(16_000)
    });
    const size = Number(response.headers.get("content-length"));
    if (response.status !== 200 || response.headers.get("content-type") !== "image/jpeg" ||
        size <= 0 || size > 512 * 1024) {
      await response.body?.cancel();
      return res.json({});
    }
    const picture = Buffer.from(await response.arrayBuffer());
    return res.json({ image: `data:image/jpeg;base64,${picture.toString("base64")}` });
  } catch {
    return res.json({});
  }
}

async function preview(req, res) {
  res.set("Cache-Control", "private, no-store");
  const value = req.body?.url;
  if (!req.is("application/json") || typeof value !== "string" || value.length > 2040) return res.sendStatus(400);
  if (req.body.render === "browser") return screenshot(value, res);
  const signal = AbortSignal.timeout(4500);
  try {
    const page = await readPublic(URL.parse(value), signal, new Set(["text/html", "application/xhtml+xml"]), 512 * 1024);
    if (!page) return res.json({});
    const { title, description, image } = metadata(page.data.toString("utf8"));
    const picture = image && await readPublic(URL.parse(image, page.url), signal, imageTypes, 1024 * 1024).catch(() => undefined);
    return res.json({
      title, description,
      ...(picture && { image: `data:${picture.type};base64,${picture.data.toString("base64")}` })
    });
  } catch {
    return res.json({});
  }
}

module.exports = { preview };
