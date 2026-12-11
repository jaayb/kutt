exports.up = knex => knex.schema.alterTable("users", table => {
  table.string("default_link_domain", 255);
});

exports.down = knex => knex.schema.alterTable("users", table => {
  table.dropColumn("default_link_domain");
});
