const knex = require("../knex");
const catalog = require("./catalog.queries");
const { getShortURL } = require("../utils");

function query(userId, scope = {}) {
  const result = knex("link_conversions as c").join("links as l", "l.id", "c.link_id")
    .leftJoin("domains as d", "d.id", "l.domain_id").where("l.user_id", userId);
  if (scope.linkId !== undefined) result.where("l.id", scope.linkId);
  if (scope.domainId !== undefined) result.where("l.domain_id", scope.domainId);
  if (scope.range?.start !== undefined) result.where("c.converted_at", ">=", scope.range.start);
  if (scope.range?.end !== undefined) result.where("c.converted_at", "<", scope.range.end);
  if (scope.visitor && scope.visitor !== "browser") result.whereRaw("1 = 0");
  if (scope.dimension) {
    result.join("click_events as source", "source.conversion_id", "c.click_id");
    if (scope.dimension === "referrer_host" && scope.value === "(direct)") result.whereNull("source.referrer_host");
    else result.where("source." + scope.dimension, scope.value);
  }
  return catalog.scopeLinks(result, "l", scope);
}

async function overview(userId, scope) {
  const base = query(userId, scope);
  const [counts, events, links] = await Promise.all([
    base.clone().count("* as total").first(),
    base.clone().select("c.event as value").count("* as total").groupBy("c.event")
      .orderBy("total", "desc").orderBy("c.event").limit(10),
    base.clone().select("l.uuid", "l.address", "d.address as domain").count("* as total")
      .groupBy("l.uuid", "l.address", "d.address").orderBy("total", "desc").orderBy("l.uuid").limit(10)
  ]);
  return {
    total: Number(counts.total),
    breakdowns: [
      { label: "Top events", rows: events.map(row => ({ ...row, total: Number(row.total) })) },
      { label: "Top converting links", rows: links.map(row => ({
        value: getShortURL(row.address, row.domain).link,
        href: "/stats?" + new URLSearchParams({ id: row.uuid }),
        total: Number(row.total)
      })) }
    ]
  };
}

module.exports = { overview };
