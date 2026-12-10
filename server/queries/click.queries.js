const knex = require("../knex");
const { getShortURL } = require("../utils");
const env = require("../env");
const catalog = require("./catalog.queries");

const locationDimensions = [
  { column: "region", label: "Top states and regions" },
  { column: "city", label: "Top cities" }
];
const dimensions = [
  ...locationDimensions,
  { column: "referrer_host", label: "Top referrers" },
  { column: "social_referrer", label: "Top social referrers" },
  { column: "utm_source", label: "Top UTM sources" },
  { column: "utm_medium", label: "Top UTM mediums" },
  { column: "utm_campaign", label: "Top UTM campaigns" },
  { column: "utm_content", label: "Top UTM content" },
  { column: "utm_term", label: "Top UTM terms" }
];
const overviewDimensions = [
  ...dimensions,
  { column: "country", label: "Top countries" },
  { column: "browser", label: "Top browsers" },
  { column: "os", label: "Top operating systems" }
];
const detailColumns = [
  "clicked_at", "referrer", "referrer_host", "social_referrer", "country", "region", "city", "browser",
  "os", "method", "is_bot", "traffic_kind", "ip_address", "utm_source", "utm_medium",
  "utm_campaign", "utm_content", "utm_term"
];
const visitorTypes = [
  { value: "browser", label: "Browser-like" },
  { value: "preview", label: "Link preview or prefetch" },
  { value: "bot", label: "Suspected bot" },
  { value: "unknown", label: "Unclassified" },
  { value: "automated", label: "Bots and previews" }
];
const trafficLabels = Object.fromEntries(visitorTypes.map(item => [item.value, item.label]));

function kindExpression(table = "c") {
  return knex.raw("coalesce(??, case when ?? then 'bot' when ?? not in ('other', '') then 'browser' else 'unknown' end)",
    [table + ".traffic_kind", table + ".is_bot", table + ".browser"]);
}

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
    location: [row.city, row.region, row.country].filter(Boolean).join(", "),
    is_bot: Boolean(row.is_bot),
    trafficLabel: trafficLabels[row.traffic_kind || (row.is_bot ? "bot" : row.browser && row.browser !== "other" ? "browser" : "unknown")]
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

function locationLabel(column, table = "") {
  if (column === "region") return knex.raw("concat_ws(', ', ??, ??)", [table + "region", table + "country"]);
  if (column === "city") return knex.raw("concat_ws(', ', ??, ??, ??)", [table + "city", table + "region", table + "country"]);
  return column;
}

async function ranked(request, reports) {
  return Promise.all(reports.map(async ({ column, label }) => {
    const field = locationLabel(column);
    const rows = await request.clone()
      .whereNotNull(column)
      .select({ value: field })
      .count("* as total")
      .groupBy(field)
      .orderBy([{ column: "total", order: "desc" }, { column: "value", order: "asc" }])
      .limit(10);
    return { column, label, rows: rows.map(row => ({ value: row.value, total: Number(row.total) })) };
  }));
}

function breakdowns(linkId) {
  return ranked(knex("click_events").where({ link_id: linkId, is_bot: false })
    .where("clicked_at", ">=", cutoff()), dimensions);
}

function accountEvents(userId, { domainId, linkId, range, folderId, tag, dimension, value, visitor }) {
  const request = knex("click_events as c")
    .join("links as l", "l.id", "c.link_id")
    .leftJoin("domains as d", "d.id", "l.domain_id")
    .where("l.user_id", userId);
  if (range?.start !== undefined) request.where("c.clicked_at", ">=", range.start);
  if (range?.end !== undefined) request.where("c.clicked_at", "<", range.end);
  if (domainId !== undefined) request.where("l.domain_id", domainId);
  if (linkId !== undefined) request.where("l.id", linkId);
  if (dimension && overviewDimensions.some(item => item.column === dimension)) {
    if (dimension === "referrer_host" && value === "(direct)") request.whereNull("c.referrer_host");
    else if (dimension === "city" || dimension === "region") {
      request.whereNotNull("c." + dimension).whereRaw("? = ?", [locationLabel(dimension, "c."), value]);
    } else request.where("c." + dimension, value);
  }
  if (visitor === "automated") request.whereIn(kindExpression(), ["bot", "preview"]);
  else if (visitor) request.where(kindExpression(), visitor);
  return catalog.scopeLinks(request, "l", { folderId, tag });
}

async function locations(userId, scope) {
  const request = accountEvents(userId, scope).whereNotNull("c.country");
  const rankedLocations = (columns, required) => request.clone().whereNotNull(required)
    .select(columns).count("* as total").groupBy(columns)
    .orderBy([{ column: "total", order: "desc" }, ...columns.map(column => ({ column, order: "asc" }))])
    .limit(200);
  const [cities, regions] = await Promise.all([
    rankedLocations(["c.country", "c.region", "c.city"], "c.city"),
    rankedLocations(["c.country", "c.region"], "c.region")
  ]);
  return { cities, regions };
}

async function overview(userId, scope) {
  const request = accountEvents(userId, scope);
  const [counts, reports, folders, tags] = await Promise.all([
    request.clone().select({ kind: kindExpression() }).count("* as total").groupBy(kindExpression()),
    ranked(request, overviewDimensions),
    request.clone().join("link_folders as f", "f.id", "l.folder_id")
      .select("f.id", "f.name as value").count("* as total").groupBy("f.id", "f.name")
      .orderBy("total", "desc").orderBy("f.name").limit(10),
    request.clone().join("link_tags as t", "t.link_id", "l.id")
      .select("t.name as value").count("* as total").groupBy("t.name")
      .orderBy("total", "desc").orderBy("t.name").limit(10)
  ]);
  return { ...kindTotals(counts), reports, folders, tags };
}

function kindTotals(groups) {
  const counts = Object.fromEntries(groups.map(row => [row.kind, Number(row.total)]));
  return {
    totalClicks: Object.values(counts).reduce((total, value) => total + value, 0),
    browserClicks: counts.browser || 0,
    previewClicks: counts.preview || 0,
    botClicks: counts.bot || 0,
    unknownClicks: counts.unknown || 0
  };
}

async function totals(userId, scope) {
  const [{ total }] = await accountEvents(userId, scope).count("* as total");
  return Number(total);
}

async function linkChanges(userId, scope, previous) {
  const boundary = scope.range.start;
  const rows = await accountEvents(userId, { ...scope, range: { start: previous.start, end: scope.range.end } })
    .select("l.uuid", "l.address", "d.address as domain", {
      current: knex.raw("sum(case when c.clicked_at >= ? then 1 else 0 end)", [boundary]),
      previous: knex.raw("sum(case when c.clicked_at < ? then 1 else 0 end)", [boundary])
    })
    .groupBy("l.uuid", "l.address", "d.address")
    .orderByRaw("abs(sum(case when c.clicked_at >= ? then 1 else -1 end)) desc", [boundary])
    .orderBy("l.uuid").limit(10);
  return rows.map(row => ({
    linkUuid: row.uuid,
    value: getShortURL(row.address, row.domain).link,
    current: Number(row.current),
    previous: Number(row.previous),
    delta: Number(row.current) - Number(row.previous)
  }));
}

function streamRows(userId, scope) {
  return accountEvents(userId, scope)
    .select(...detailColumns.map(column => "c." + column), "l.address", "l.uuid", "d.address as domain")
    .orderBy([{ column: "c.clicked_at", order: "desc" }, { column: "c.id", order: "desc" }]);
}

function normalizeStreamRow({ address, domain, uuid, ...row }) {
  return { ...normalize(row), shortLink: getShortURL(address, domain).link, linkUuid: uuid };
}

async function stream(userId, scope, page, pageSize) {
  const rows = await streamRows(userId, scope).offset((page - 1) * pageSize).limit(pageSize + 1);
  return { rows: rows.slice(0, pageSize).map(normalizeStreamRow), hasNext: rows.length > pageSize };
}

async function* exportRows(userId, scope) {
  for await (const row of streamRows(userId, scope).stream()) yield normalizeStreamRow(row);
}

async function removeExpired(now = Date.now()) {
  if (!retentionDays) return 0;
  return knex("click_events").where("clicked_at", "<", now - retentionDays * 86_400_000).delete();
}

module.exports = { add, recent, breakdowns, locations, overview, totals, linkChanges, stream, exportRows, dimensions: overviewDimensions, visitorTypes, retentionDays, removeExpired };
