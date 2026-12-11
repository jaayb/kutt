exports.up = knex => knex.schema.alterTable("click_events", table => {
  table.string("region", 100);
  table.string("city", 100);
});

exports.down = knex => knex.schema.alterTable("click_events", table => {
  table.dropColumns("region", "city");
});
