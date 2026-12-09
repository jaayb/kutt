exports.up = async knex => {
  await knex.schema.createTable("saved_link_tags", table => {
    table.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    table.string("name", 48).notNullable();
    table.primary(["user_id", "name"]);
  });

  await knex.raw(`
    insert into saved_link_tags (user_id, name)
    select distinct links.user_id, link_tags.name
    from link_tags join links on links.id = link_tags.link_id
    where links.user_id is not null
  `);
};

exports.down = knex => knex.schema.dropTable("saved_link_tags");
