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

function eventFor(data, browser, os, country, storeIp) {
  return {
    link_id: data.link.id,
    clicked_at: data.clickedAt,
    referrer: referrerPath(data.referrer),
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    browser,
    os,
    method: data.method,
    is_bot: data.bot,
    ip_address: storeIp && isIP(data.ip) ? data.ip : null
  };
}

module.exports = { recordRedirect, eventFor };
