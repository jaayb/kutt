const knex = require("../knex");

function cutoff(now = Date.now()) {
  return now - 30 * 86_400_000;
}

function add(event) {
  return knex("click_events").insert(event);
}

async function recent(linkId) {
  const rows = await knex("click_events")
    .where("link_id", linkId)
    .where("clicked_at", ">=", cutoff())
    .select("clicked_at", "referrer", "country", "browser", "os", "method", "is_bot", "ip_address")
    .orderBy([{ column: "clicked_at", order: "desc" }, { column: "id", order: "desc" }])
    .limit(100);
  return rows.map(row => ({
    ...row,
    clicked_at: new Date(Number(row.clicked_at)).toISOString(),
    is_bot: Boolean(row.is_bot)
  }));
}

function removeExpired(now = Date.now()) {
  return knex("click_events").where("clicked_at", "<", cutoff(now)).delete();
}

module.exports = { add, recent, removeExpired };
