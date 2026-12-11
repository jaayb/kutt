const { Resolver } = require("node:dns").promises;
const { BlockList, isIP } = require("node:net");
const http = require("node:http");
const https = require("node:https");
const { Parser } = require("htmlparser2");
const env = require("../env");

const blocked = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3]
]) blocked.addSubnet(network, bits);
blocked.addAddress("168.63.129.16");

const imageTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);

async function readPublic(url, signal, acceptedTypes, maxBytes, redirects = 3) {
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return;
  // Resolve public IPv4 addresses once, then pin the connection to the checked address.
  const resolver = new Resolver({ timeout: 1000, tries: 1 });
  if (env.LINK_PREVIEW_DNS_SERVER) resolver.setServers([env.LINK_PREVIEW_DNS_SERVER]);
  const addresses = isIP(url.hostname) === 4 ? [url.hostname] : await resolver.resolve4(url.hostname);
  if (!addresses.length || addresses.some(address => blocked.check(address))) return;

  const transport = url.protocol === "https:" ? https : http;
  const response = await new Promise((resolve, reject) => {
    transport.get(url, {
      signal, agent: false, family: 4,
      lookup: (_host, _options, done) => done(null, addresses[0], 4),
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

async function preview(req, res) {
  res.set("Cache-Control", "private, no-store");
  const value = req.body?.url;
  if (!req.is("application/json") || typeof value !== "string" || value.length > 2040) return res.sendStatus(400);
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
