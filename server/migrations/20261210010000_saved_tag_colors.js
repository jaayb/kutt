exports.up = knex => knex.schema.alterTable("saved_link_tags", table => {
  table.string("color", 12).notNullable().defaultTo("gray");
});

exports.down = knex => knex.schema.alterTable("saved_link_tags", table => {
  table.dropColumn("color");
});
