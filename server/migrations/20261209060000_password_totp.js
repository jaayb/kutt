exports.up = async knex => {
  await knex.schema.alterTable("users", table => {
    table.boolean("twoFactorEnabled").notNullable().defaultTo(false);
  });
  await knex.schema.alterTable("auth_sessions", table => {
    table.boolean("enrollmentOnly").notNullable().defaultTo(false);
  });
  await knex.schema.createTable("auth_two_factors", table => {
    table.increments("id").primary();
    table.integer("userId").unsigned().notNullable().unique().references("users.id").onDelete("CASCADE");
    table.text("secret").notNullable();
    table.text("backupCodes").notNullable();
    table.boolean("verified").notNullable().defaultTo(true);
    table.integer("failedVerificationCount").notNullable().defaultTo(0);
    table.dateTime("lockedUntil");
  });
};

exports.down = async knex => {
  await knex.schema.dropTable("auth_two_factors");
  await knex.schema.alterTable("auth_sessions", table => table.dropColumn("enrollmentOnly"));
  await knex.schema.alterTable("users", table => table.dropColumn("twoFactorEnabled"));
};
