const knex = require("../knex");
const { CustomError } = require("../utils");

async function record(req, res) {
  const { click_id, event_id, event } = req.body ?? {};
  if (typeof click_id !== "string" || !/^[0-9a-f-]{36}$/i.test(click_id) ||
      typeof event_id !== "string" || !/^[A-Za-z0-9._:-]{1,100}$/.test(event_id) ||
      typeof event !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(event)) {
    throw new CustomError("Send a valid click_id, event_id, and event name.", 400);
  }
  const result = await knex.transaction(async trx => {
    const click = await trx("click_events as c").join("links as l", "l.id", "c.link_id")
      .where("l.user_id", req.user.id).where("c.conversion_id", click_id)
      .select("c.link_id").first();
    if (!click) throw new CustomError("Click not found.", 404);
    await trx("link_conversions").insert({
      link_id: click.link_id, click_id, event_id, event, converted_at: Date.now()
    }).onConflict(["link_id", "event_id"]).ignore();
    const stored = await trx("link_conversions").where({ link_id: click.link_id, event_id }).first();
    if (stored.click_id !== click_id || stored.event !== event) {
      throw new CustomError("Event ID is already used for a different conversion.", 409);
    }
    return { event_id: stored.event_id, event: stored.event };
  });
  res.setHeader("Cache-Control", "private, no-store");
  return res.json(result);
}

module.exports = { record };
