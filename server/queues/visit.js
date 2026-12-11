const useragent = require("express-useragent").default;
const geoip = require("geoip-lite");
const URL = require("node:url");

const { removeWww, getUseragentBrowser, getUseragentOS } = require("../utils");
const query = require("../queries");
const clicks = require("../queries/click.queries");
const { eventFor } = require("../utils/click");
const env = require("../env");

module.exports = function({ data }) {
  const tasks = [];
  
  
  // the following line is for backward compatibility
  // used to send the whole header to get the user agent
  const userAgent = data.userAgent || data.headers?.["user-agent"] || "";
  const agent = useragent.parse(userAgent);
  const browser = getUseragentBrowser(agent);
  const os = getUseragentOS(agent);
  const referrer = data.referrer && removeWww(URL.parse(data.referrer).hostname);
  const geo = geoip.lookup(data.ip);
  const country = (data.country || geo?.country)?.slice(0, 2).toUpperCase() || "Unknown";

  if (env.CLICK_LOG_ENABLED && data.clickedAt) {
    const matchingGeo = geo?.country === country ? geo : undefined;
    tasks.push(clicks.add(eventFor(data, browser, os, country, env.CLICK_LOG_STORE_IP, matchingGeo)).catch(() => {
      console.error("Could not record click details.");
    }));
  }
  if (data.counted === false) return Promise.all(tasks);

  tasks.push(query.link.incrementVisit({ id: data.link.id }));
  tasks.push(
    query.visit.add({
      browser,
      country,
      os,
      link_id: data.link.id,
      user_id: data.link.user_id,
      referrer: (referrer && referrer.replace(/\./gi, "[dot]")) || "Direct"
    })
  );

  return Promise.all(tasks);
}
