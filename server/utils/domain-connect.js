const { createPrivateKey, sign } = require("node:crypto");
const env = require("../env");

const hostName = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());

function config() {
  if (!env.DOMAIN_CONNECT_SYNC_URL || !env.DOMAIN_CONNECT_PROVIDER_ID || !env.DOMAIN_CONNECT_SERVICE_ID ||
      !env.DOMAIN_CONNECT_PRIVATE_KEY || !env.DOMAIN_CONNECT_KEY || !hostName.test(env.SERVER_CNAME_ADDRESS)) return;
  const base = new URL(env.DOMAIN_CONNECT_SYNC_URL);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) return;
  const key = createPrivateKey(env.DOMAIN_CONNECT_PRIVATE_KEY);
  if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 2048) return;
  base.pathname = base.pathname.replace(/\/$/, "") + "/v2/domainTemplates/providers/" +
    encode(env.DOMAIN_CONNECT_PROVIDER_ID) + "/services/" + encode(env.DOMAIN_CONNECT_SERVICE_ID) + "/apply";
  return { base, key, target: env.SERVER_CNAME_ADDRESS };
}

function applyUrl(settings, address, zone, returnUrl) {
  if (!hostName.test(address) || !hostName.test(zone) || !address.endsWith("." + zone)) return;
  const host = address.slice(0, -(zone.length + 1));
  const query = [["cname", settings.target], ["domain", zone], ["host", host], ["redirect_uri", returnUrl]]
    .map(([name, value]) => name + "=" + encode(value)).join("&");
  const signature = sign("RSA-SHA256", Buffer.from(query), settings.key).toString("base64");
  const key = "key=" + encode(env.DOMAIN_CONNECT_KEY);
  const sig = "sig=" + encode(signature);
  // Cloudflare requires the signature to be the last query parameter.
  const cloudflare = settings.base.hostname.endsWith(".cloudflare.com");
  return settings.base.href + "?" + query + "&" + (cloudflare ? key + "&" + sig : sig + "&" + key);
}

module.exports = { applyUrl, config, hostName };
