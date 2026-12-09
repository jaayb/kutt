exports.up = async knex => {
  await knex.schema.createTable("link_folders", table => {
    table.increments("id").primary();
    table.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    table.string("name", 80).notNullable();
    table.unique(["user_id", "name"]);
  });
  await knex.schema.alterTable("links", table => {
    table.integer("folder_id").unsigned().nullable().references("link_folders.id").onDelete("SET NULL");
    table.index(["user_id", "folder_id"]);
    table.boolean("track_conversions").notNullable().defaultTo(false);
  });
  await knex.schema.createTable("link_tags", table => {
    table.integer("link_id").unsigned().notNullable().references("links.id").onDelete("CASCADE");
    table.string("name", 48).notNullable();
    table.primary(["link_id", "name"]);
    table.index(["name", "link_id"]);
  });
  await knex.schema.createTable("utm_presets", table => {
    table.increments("id").primary();
    table.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    table.string("name", 80).notNullable();
    for (const field of ["source", "medium", "campaign", "content", "term"]) table.string(field, 255);
    table.unique(["user_id", "name"]);
  });
  await knex.schema.alterTable("click_events", table => {
    table.string("traffic_kind", 16);
    table.string("conversion_id", 36).unique();
  });
  await knex.schema.createTable("link_conversions", table => {
    table.increments("id").primary();
    table.integer("link_id").unsigned().notNullable().references("links.id").onDelete("CASCADE");
    table.string("click_id", 36).notNullable();
    table.string("event_id", 100).notNullable();
    table.string("event", 64).notNullable();
    table.bigInteger("converted_at").notNullable();
    table.unique(["link_id", "event_id"]);
    table.index(["link_id", "converted_at"]);
  });

  // The old CSV importer saved Short.io tags on the final Description line.
  let after = 0;
  for (;;) {
    const rows = await knex("links").where("id", ">", after)
      .where("description", "like", "%Tags:%").select("id", "description").orderBy("id").limit(250);
    if (!rows.length) break;
    for (const row of rows) {
      const line = /(?:^|\r?\n)Tags: ([^\r\n]+)$/.exec(row.description);
      if (!line) continue;
      const tags = [...new Set(line[1].split(/[,;]/).map(tag => tag.trim().toLowerCase())
        .filter(tag => tag && tag.length <= 48))].slice(0, 20);
      if (tags.length) await knex("link_tags").insert(tags.map(name => ({ link_id: row.id, name })));
    }
    after = rows.at(-1).id;
  }
};

exports.down = async knex => {
  await knex.schema.dropTable("link_conversions");
  await knex.schema.alterTable("click_events", table => {
    table.dropUnique("conversion_id");
    table.dropColumns("traffic_kind", "conversion_id");
  });
  await knex.schema.dropTable("utm_presets");
  await knex.schema.dropTable("link_tags");
  await knex.schema.alterTable("links", table => {
    table.dropIndex(["user_id", "folder_id"]);
    table.dropColumns("folder_id", "track_conversions");
  });
  await knex.schema.dropTable("link_folders");
};
