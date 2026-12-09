const { isIP } = require("node:net");
const { isbot } = require("isbot");
const env = require("../env");

function recordRedirect(req, link, counted) {
  if (!link.user_id) return;
  const userAgent = req.get("User-Agent");
  const bot = isbot(userAgent);
  const count = counted ?? !bot;
  if (!count && !env.CLICK_LOG_ENABLED) return;

  require("../queues").visit.add({
    link,
    userAgent,
    ip: req.ip,
    country: req.get("CF-IPCountry"),
    referrer: req.get("Referer"),
    method: req.method,
    clickedAt: Date.now(),
    bot,
    counted: count
  });
}

function referrerPath(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") {
      // Referrer query strings and fragments can contain credentials.
      return (url.origin + url.pathname).slice(0, 2040);
    }
  } catch {
    // The Referer header is optional and client-controlled.
  }
  return null;
}

const socialSites = {
  Facebook: ["facebook.com", "fb.com", "fb.me"],
  Instagram: ["instagram.com"],
  TikTok: ["tiktok.com"],
  YouTube: ["youtube.com", "youtu.be"],
  Reddit: ["reddit.com", "redd.it"],
  LinkedIn: ["linkedin.com", "lnkd.in"],
  Pinterest: ["pinterest.com", "pin.it"],
  Threads: ["threads.net", "threads.com"],
  X: ["x.com", "twitter.com", "t.co"]
};

function attribution(referrer, target) {
  const hostname = referrer ? new URL(referrer).hostname.toLowerCase().replace(/^www\./, "") : null;
  const social = hostname && Object.entries(socialSites).find(([, domains]) =>
    domains.some(domain => hostname === domain || hostname.endsWith("." + domain))
  )?.[0];

  let params;
  try {
    params = new URL(target).searchParams;
  } catch {
    // Some supported destinations do not have URL query fields.
  }
  const utms = Object.fromEntries(["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].map(name => [
    name, params?.get(name)?.trim().slice(0, 255) || null
  ]));
  return { referrer_host: hostname?.slice(0, 255) || null, social_referrer: social || null, ...utms };
}

function eventFor(data, browser, os, country, storeIp) {
  const referrer = referrerPath(data.referrer);
  return {
    link_id: data.link.id,
    clicked_at: data.clickedAt,
    referrer,
    ...attribution(referrer, data.link.target),
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    browser,
    os,
    method: data.method,
    is_bot: data.bot,
    ip_address: storeIp && isIP(data.ip) ? data.ip : null
  };
}

module.exports = { recordRedirect, eventFor };
