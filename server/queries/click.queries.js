const knex = require("../knex");
const { getShortURL } = require("../utils");
const env = require("../env");

const dimensions = [
  { column: "referrer_host", label: "Top referrers" },
  { column: "social_referrer", label: "Top social referrers" },
  { column: "utm_source", label: "Top UTM sources" },
  { column: "utm_medium", label: "Top UTM mediums" },
  { column: "utm_campaign", label: "Top UTM campaigns" }
];
const overviewDimensions = [
  ...dimensions,
  { column: "country", label: "Top countries" },
  { column: "browser", label: "Top browsers" },
  { column: "os", label: "Top operating systems" }
];
const detailColumns = [
  "clicked_at", "referrer", "referrer_host", "social_referrer", "country", "browser",
  "os", "method", "is_bot", "ip_address", "utm_source", "utm_medium",
  "utm_campaign", "utm_content", "utm_term"
];
const pageSize = 100;
const retentionDays = env.CLICK_LOG_RETENTION_DAYS;
if (!Number.isSafeInteger(retentionDays) || retentionDays < 0) {
  throw new Error("CLICK_LOG_RETENTION_DAYS must be a nonnegative integer.");
}

function cutoff(now = Date.now()) {
  return now - 30 * 86_400_000;
}

function add(event) {
  return knex("click_events").insert(event);
}

function normalize(row) {
  const timestamp = new Date(Number(row.clicked_at)).toISOString();
  return {
    ...row,
    clicked_at: timestamp,
    display_time: timestamp.slice(0, 16).replace("T", " "),
    is_bot: Boolean(row.is_bot)
  };
}

async function recent(linkId) {
  const rows = await knex("click_events")
    .where("link_id", linkId)
    .where("clicked_at", ">=", cutoff())
    .select(detailColumns)
    .orderBy([{ column: "clicked_at", order: "desc" }, { column: "id", order: "desc" }])
    .limit(pageSize);
  return rows.map(normalize);
}

async function ranked(request, reports) {
  return Promise.all(reports.map(async ({ column, label }) => {
    const rows = await request.clone()
      .whereNotNull(column)
      .select(column + " as value")
      .count("* as total")
      .groupBy(column)
      .orderBy([{ column: "total", order: "desc" }, { column, order: "asc" }])
      .limit(10);
    return { column, label, rows: rows.map(row => ({ value: row.value, total: Number(row.total) })) };
  }));
}

function breakdowns(linkId) {
  return ranked(knex("click_events").where({ link_id: linkId, is_bot: false })
    .where("clicked_at", ">=", cutoff()), dimensions);
}

function accountEvents(userId, domainId, range) {
  const request = knex("click_events as c")
    .join("links as l", "l.id", "c.link_id")
    .leftJoin("domains as d", "d.id", "l.domain_id")
    .where("l.user_id", userId);
  if (range?.start !== undefined) request.where("c.clicked_at", ">=", range.start);
  if (range?.end !== undefined) request.where("c.clicked_at", "<", range.end);
  if (domainId !== undefined) request.where("l.domain_id", domainId);
  return request;
}

async function overview(userId, domainId, range = { start: cutoff() }) {
  const request = accountEvents(userId, domainId, range);
  const browser = request.clone().where("c.is_bot", false);
  const [counts, reports] = await Promise.all([
    request.clone().select("c.is_bot").count("* as total").groupBy("c.is_bot"),
    ranked(browser, dimensions)
  ]);
  const browserClicks = Number(counts.find(row => !row.is_bot)?.total || 0);
  const botClicks = Number(counts.find(row => row.is_bot)?.total || 0);
  return {
    totalClicks: browserClicks + botClicks,
    browserClicks,
    botClicks,
    reports
  };
}

async function stream(userId, { linkId, domainId, dimension, value, visitor, page, range }) {
  const request = accountEvents(userId, domainId, range);
  if (linkId) request.where("l.id", linkId);
  if (dimension && overviewDimensions.some(item => item.column === dimension)) request.where("c." + dimension, value);
  if (visitor) request.where("c.is_bot", visitor === "bot");

  const result = await request
    .select(...detailColumns.map(column => "c." + column), "l.address", "l.uuid", "d.address as domain")
    .orderBy([{ column: "c.clicked_at", order: "desc" }, { column: "c.id", order: "desc" }])
    .offset((page - 1) * pageSize)
    .limit(pageSize + 1);
  return {
    rows: result.slice(0, pageSize).map(({ address, domain, uuid, ...row }) => ({
      ...normalize(row), shortLink: getShortURL(address, domain).link, linkUuid: uuid
    })),
    hasNext: result.length > pageSize
  };
}

async function removeExpired(now = Date.now()) {
  if (!retentionDays) return 0;
  return knex("click_events").where("clicked_at", "<", now - retentionDays * 86_400_000).delete();
}

module.exports = { add, recent, breakdowns, overview, stream, dimensions: overviewDimensions, retentionDays, removeExpired };
