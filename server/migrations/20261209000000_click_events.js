exports.up = knex => knex.schema.createTable("click_events", table => {
  table.increments("id");
  table.integer("link_id").unsigned().notNullable().references("id").inTable("links").onDelete("CASCADE");
  table.bigInteger("clicked_at").notNullable();
  table.string("referrer", 2040);
  table.string("country", 2);
  table.string("browser", 32).notNullable();
  table.string("os", 32).notNullable();
  table.string("method", 8).notNullable();
  table.boolean("is_bot").notNullable();
  table.string("ip_address", 45);
  table.index(["link_id", "clicked_at"]);
  table.index("clicked_at");
});

exports.down = knex => knex.schema.dropTable("click_events");
