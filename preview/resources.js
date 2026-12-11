const http = require("node:http");
const https = require("node:https");
const { createBrotliDecompress, createGunzip, createInflate } = require("node:zlib");
const publicIPv4 = require("../server/utils/public-ipv4");

const compression = {
  br: createBrotliDecompress,
  gzip: createGunzip,
  deflate: createInflate
};
const responseHeaders = [
  "content-type", "content-security-policy", "access-control-allow-origin", "access-control-allow-credentials",
  "cross-origin-resource-policy", "referrer-policy", "x-content-type-options"
];
const resourceLimit = 4 * 1024 * 1024;

function loadResources(userAgent, signal) {
  const addresses = new Map();
  let remainingRequests = 180;
  let remainingBytes = 24 * 1024 * 1024;

  async function fetch(url, method = "GET", requestHeaders = {}, redirects = 4) {
    if (!url || !["http:", "https:"].includes(url.protocol) || url.port ||
        url.username || url.password || signal.aborted || --remainingRequests < 0 || remainingBytes <= 0) return;

    if (!addresses.has(url.hostname)) {
      addresses.set(url.hostname, publicIPv4(url.hostname, process.env.LINK_PREVIEW_DNS_SERVER).catch(() => undefined));
    }
    const ip = await addresses.get(url.hostname);
    if (!ip || signal.aborted) return;
    const transport = url.protocol === "https:" ? https : http;

    const response = await new Promise((resolve, reject) => {
      const req = transport.request(url, {
        signal, method, agent: false, family: 4,
        lookup: (_host, _options, done) => done(null, ip, 4),
        headers: {
          "User-Agent": userAgent,
          Accept: requestHeaders.accept || "*/*",
          "Accept-Encoding": "identity",
          "Accept-Language": "en-US,en;q=0.9",
          ...(requestHeaders.origin && { Origin: requestHeaders.origin })
        }
      }, resolve);
      req.setTimeout(3500, () => req.destroy());
      req.on("error", reject).end();
    });
    const status = response.statusCode;
    if ([301, 302, 303, 307, 308].includes(status)) {
      response.destroy();
      if (response.headers.location && redirects > 0) {
        return fetch(URL.parse(response.headers.location, url), method, requestHeaders, redirects - 1);
      }
      return;
    }

    const headers = {};
    for (const name of responseHeaders) {
      if (typeof response.headers[name] === "string") headers[name] = response.headers[name];
    }
    if (method === "HEAD" || status === 204 || status === 304) {
      response.resume();
      return { url: url.href, status, headers, body: Buffer.alloc(0) };
    }

    const encoding = response.headers["content-encoding"];
    let stream = response;
    if (encoding && encoding !== "identity") {
      const decompress = Object.hasOwn(compression, encoding) && compression[encoding];
      if (!decompress) {
        response.destroy();
        return;
      }
      stream = decompress();
      response.on("error", error => stream.destroy(error));
      response.pipe(stream);
    }
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of stream) {
        remainingBytes -= chunk.length;
        size += chunk.length;
        if (size > resourceLimit || remainingBytes < 0) return;
        chunks.push(chunk);
      }
      return { url: url.href, status, headers, body: Buffer.concat(chunks, size) };
    } finally {
      response.destroy();
    }
  }

  return async (url, method, headers) => {
    try {
      return await fetch(URL.parse(url), method, headers);
    } catch {
      return undefined;
    }
  };
}

module.exports = loadResources;
