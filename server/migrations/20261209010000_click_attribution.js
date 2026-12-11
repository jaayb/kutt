const columns = ["referrer_host", "social_referrer", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

exports.up = knex => knex.schema.alterTable("click_events", table => {
  for (const column of columns) table.string(column, 255);
});

exports.down = knex => knex.schema.alterTable("click_events", table => {
  table.dropColumns(...columns);
});
