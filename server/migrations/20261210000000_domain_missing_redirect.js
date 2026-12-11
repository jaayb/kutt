exports.up = knex => knex.schema.alterTable("domains", table => {
  table.string("missing_redirect", 2040);
});

exports.down = knex => knex.schema.alterTable("domains", table => {
  table.dropColumn("missing_redirect");
});
