const http = require("node:http");
const net = require("node:net");
const publicIPv4 = require("../server/utils/public-ipv4");

async function startProxy() {
  const sockets = new Set();
  const addresses = new Map();
  let remaining = 180;

  function lookup(hostname) {
    if (!addresses.has(hostname)) {
      addresses.set(hostname, publicIPv4(hostname, process.env.LINK_PREVIEW_DNS_SERVER).catch(() => undefined));
    }
    return addresses.get(hostname);
  }

  function track(socket) {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.setTimeout(10_000, () => socket.destroy());
    return socket;
  }

  const server = http.createServer(async (req, res) => {
    const url = URL.parse(req.url);
    if (--remaining < 0 || !url || url.protocol !== "http:" || url.port ||
        url.username || url.password || !["GET", "HEAD"].includes(req.method)) {
      res.writeHead(403).end();
      return;
    }
    const ip = await lookup(url.hostname);
    if (!ip || res.destroyed) {
      res.writeHead(403).end();
      return;
    }
    const headers = { ...req.headers, host: url.host };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];
    const upstream = http.request(url, {
      agent: false,
      method: req.method,
      headers,
      family: 4,
      lookup: (_, __, done) => done(null, ip, 4)
    }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on("socket", track);
    upstream.on("error", () => res.destroy());
    res.on("close", () => upstream.destroy());
    upstream.end();
  });

  server.on("connection", track);
  server.on("connect", async (req, client, head) => {
    const match = /^([a-z0-9.-]+):443$/i.exec(req.url);
    const ip = --remaining >= 0 && match && await lookup(match[1]);
    if (!ip || client.destroyed) {
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    const upstream = track(net.connect(443, ip));
    upstream.once("connect", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
    client.once("close", () => upstream.destroy());
    upstream.once("close", () => client.destroy());
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: "http://127.0.0.1:" + server.address().port,
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    }
  };
}

module.exports = startProxy;
